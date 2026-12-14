/**
 * Cloudflare R2 短期暫存媒體層(M3 核心——「發完即刪 + 15 分鐘硬 TTL + 每小時 cron 清掃」):
 *
 * 為什麼需要暫存 URL:
 * Meta Instagram Graph API(/{ig-id}/media)與 Threads API(/{threads-id}/threads)
 * 都不接受瀏覽器 multipart 直傳,強制要求公開 HTTPS 的 `image_url` / `video_url` 讓 Meta 伺服器抓取。
 *
 * 三重安全與隱私防線:
 * 1. 無法列舉的隨機 key(`tmp/<epochMs>-<uuid>.<ext>`),嚴格限制白名單 MIME(jpg/png/mp4/mov)與大小上限
 * 2. 上傳時回傳一次性 `deleteToken`(R2 metadata 僅存 SHA-256 雜湊),發佈完成或失敗的 finally 必立即呼叫 DELETE
 * 3. 讀取端檢查 key 內建時間戳:超過 15 分鐘立即刪除並回 expired(410);另由每小時 cron 掃描漏網物件全數清除
 */
import {
  ALLOWED_MEDIA_MIME,
  STAGING_IMAGE_MAX_BYTES,
  STAGING_PREFIX,
  STAGING_TTL_MS,
  STAGING_VIDEO_MAX_BYTES,
} from '../config';
import { randomHex, sha256Hex, timingSafeEqualStr } from '../store/crypto';
import type { R2BucketLike, R2ObjectBodyLike } from '../types';

const STAGING_KEY_RE = /^tmp\/(\d{13,16})-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|mp4|mov)$/;

export function isValidStagingKey(key: string): boolean {
  return STAGING_KEY_RE.test(key);
}

/** 從 key 抽取出建立時間(ms epoch);非法 key 回 null。 */
export function parseStagingCreatedAt(key: string): number | null {
  const m = STAGING_KEY_RE.exec(key);
  if (!m) return null;
  const ts = Number(m[1]);
  return Number.isFinite(ts) ? ts : null;
}

/** 判斷暫存物件是否已逾 15 分鐘 TTL。 */
export function isStagingExpired(key: string, now = Date.now()): boolean {
  const createdAt = parseStagingCreatedAt(key);
  if (createdAt === null) return true;
  return now - createdAt >= STAGING_TTL_MS;
}

export interface StagingValidationResult {
  ok: true;
  contentType: string;
  ext: 'jpg' | 'png' | 'mp4' | 'mov';
  kind: 'image' | 'video';
}

export interface StagingValidationError {
  ok: false;
  status: number;
  error: string;
}

/** 驗證上傳的 Content-Type 與檔案大小(白名單制)。 */
export function validateStagingUpload(
  rawContentType: string,
  size: number,
): StagingValidationResult | StagingValidationError {
  const contentType = rawContentType.split(';')[0]!.trim().toLowerCase();
  const spec = ALLOWED_MEDIA_MIME[contentType];
  if (!spec) {
    return {
      ok: false,
      status: 415,
      error: `unsupported_media_type: 僅支援 image/jpeg, image/png, video/mp4, video/quicktime`,
    };
  }
  if (size <= 0) {
    return { ok: false, status: 400, error: 'empty_file' };
  }
  const limit = spec.kind === 'image' ? STAGING_IMAGE_MAX_BYTES : STAGING_VIDEO_MAX_BYTES;
  if (size > limit) {
    return {
      ok: false,
      status: 413,
      error: `payload_too_large: 上限 ${Math.round(limit / (1024 * 1024))}MB`,
    };
  }
  return { ok: true, contentType, ext: spec.ext, kind: spec.kind };
}

export interface PutStagingResult {
  key: string;
  deleteToken: string;
  expiresAt: number;
  contentType: string;
  size: number;
  kind: 'image' | 'video';
}

/** 寫入 R2 暫存桶並產生對應的一次性 deleteToken(R2 metadata 只存 SHA-256 雜湊)。 */
export async function putStagingMedia(
  bucket: R2BucketLike,
  opts: {
    data: ArrayBuffer | Uint8Array;
    contentType: string;
    ext: 'jpg' | 'png' | 'mp4' | 'mov';
    kind: 'image' | 'video';
    now?: number;
  },
): Promise<PutStagingResult> {
  const now = opts.now ?? Date.now();
  const key = `${STAGING_PREFIX}${now}-${crypto.randomUUID()}.${opts.ext}`;
  const deleteToken = randomHex(24);
  const deleteTokenHash = await sha256Hex(deleteToken);
  const size = opts.data.byteLength;

  await bucket.put(key, opts.data, {
    httpMetadata: {
      contentType: opts.contentType,
      cacheControl: 'no-store',
    },
    customMetadata: {
      deleteTokenHash,
      uploadedAt: String(now),
    },
  });

  return {
    key,
    deleteToken,
    expiresAt: now + STAGING_TTL_MS,
    contentType: opts.contentType,
    size,
    kind: opts.kind,
  };
}

export type GetStagingOutcome =
  | { status: 'ok'; object: R2ObjectBodyLike }
  | { status: 'not_found' }
  | { status: 'expired' };

/**
 * 讀取暫存媒體(供 Meta 伺服器抓取 `image_url`/`video_url`)。
 * 若已逾 15 分鐘 TTL,立即從 R2 刪除並回 `expired`,絕不提供過期檔案。
 */
export async function getStagingMedia(
  bucket: R2BucketLike,
  key: string,
  now = Date.now(),
): Promise<GetStagingOutcome> {
  if (!isValidStagingKey(key)) return { status: 'not_found' };
  if (isStagingExpired(key, now)) {
    try {
      await bucket.delete(key);
    } catch {
      // 刪除失敗不影響回報 expired,下次 cron 會再補清
    }
    return { status: 'expired' };
  }
  const obj = await bucket.get(key);
  if (!obj) return { status: 'not_found' };
  return { status: 'ok', object: obj };
}

export type DeleteStagingOutcome = 'deleted' | 'not_found' | 'forbidden';

/** 驗核一次性 deleteToken 後立即刪除暫存檔(發完即刪)。 */
export async function deleteStagingMedia(
  bucket: R2BucketLike,
  key: string,
  deleteToken: string,
): Promise<DeleteStagingOutcome> {
  if (!isValidStagingKey(key)) return 'not_found';
  if (!deleteToken || deleteToken.length < 16) return 'forbidden';

  const head = await bucket.head(key);
  if (!head) return 'not_found';
  const expectedHash = head.customMetadata?.deleteTokenHash ?? '';
  if (!expectedHash) return 'forbidden';

  const actualHash = await sha256Hex(deleteToken);
  if (!timingSafeEqualStr(actualHash, expectedHash)) return 'forbidden';

  await bucket.delete(key);
  return 'deleted';
}

/**
 * Cron 排程備援清掃:掃描所有 `tmp/` 前綴物件,刪除已超過 15 分鐘 TTL 的殘留暫存檔。
 * 即使客戶端斷網或分頁關閉導致未呼叫 DELETE,最遲於下一輪排程全數清零。
 */
export async function sweepExpiredStaging(
  bucket: R2BucketLike,
  now = Date.now(),
): Promise<{ scanned: number; deleted: number }> {
  let scanned = 0;
  let deleted = 0;
  let cursor: string | undefined;

  while (true) {
    const page = await bucket.list({ prefix: STAGING_PREFIX, limit: 500, cursor });
    const expiredKeys: string[] = [];

    for (const obj of page.objects) {
      scanned++;
      const createdAt = parseStagingCreatedAt(obj.key);
      const expiredByKey = createdAt !== null && now - createdAt >= STAGING_TTL_MS;
      const expiredByUploaded =
        createdAt === null && obj.uploaded != null && now - obj.uploaded.getTime() >= STAGING_TTL_MS;
      if (expiredByKey || expiredByUploaded) {
        expiredKeys.push(obj.key);
      }
    }

    if (expiredKeys.length > 0) {
      await bucket.delete(expiredKeys);
      deleted += expiredKeys.length;
    }

    if (!page.truncated || !page.cursor) break;
    cursor = page.cursor;
  }

  return { scanned, deleted };
}
