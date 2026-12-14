/**
 * Instagram Content Publishing API(M3,經由既有 Facebook Login for Business 與粉專 page token):
 * 依據官方文件(2026-12-13 查證):
 * https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/content-publishing/
 *
 * 三階段容器發佈(圖片僅限 JPEG;影片一律以 media_type=REELS 發佈):
 * 1. 建立容器:POST https://graph.facebook.com/v26.0/{ig-user-id}/media
 *    - 圖片:image_url + caption(選填,≤2200 字) + access_token
 *    - 影片(Reels):media_type=REELS + video_url + caption + access_token
 * 2. 輪詢狀態:GET https://graph.facebook.com/v26.0/{container-id}?fields=status_code,status&access_token=...
 *    - status_code: IN_PROGRESS | FINISHED | PUBLISHED | ERROR | EXPIRED
 * 3. 發佈容器:POST https://graph.facebook.com/v26.0/{ig-user-id}/media_publish
 *    - creation_id + access_token
 *
 * 注意:所有媒體 URL 來自 M3 R2 短期暫存桶,發佈完成(或失敗)的 finally 必立即 DELETE。
 */
import { FB_GRAPH_BASE } from '../facebook/config';
import { FacebookError, fromGraphResponse } from '../facebook/errors';
import type { Fetcher } from '../facebook/graph';

export const IG_CAPTION_MAX = 2200;
export const IG_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const IG_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

export type IgMediaType = 'IMAGE' | 'REELS';

export type ContainerPollStatus =
  | 'IN_PROGRESS'
  | 'FINISHED'
  | 'PUBLISHED'
  | 'ERROR'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface IgMediaValidationOk {
  ok: true;
  mediaType: IgMediaType;
}

export interface IgMediaValidationError {
  ok: false;
  reason: string;
}

/**
 * 驗證檔案是否符合 Instagram Graph API 規格:
 * - 圖片:官方硬性要求 JPEG(不接受 PNG/GIF/WebP),≤8MB
 * - 影片(Reels):MP4 / MOV,≤50MB(對應 R2 Worker 單請求上限)
 */
export function validateIgMedia(file: {
  name: string;
  type: string;
  size: number;
}): IgMediaValidationOk | IgMediaValidationError {
  const mime = file.type.split(';')[0]!.trim().toLowerCase();
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';

  const isJpeg = mime === 'image/jpeg' || (!mime && (ext === 'jpg' || ext === 'jpeg'));
  if (isJpeg) {
    if (file.size <= 0) return { ok: false, reason: '圖片檔案為空' };
    if (file.size > IG_IMAGE_MAX_BYTES) return { ok: false, reason: 'Instagram 圖片上限 8MB' };
    return { ok: true, mediaType: 'IMAGE' };
  }

  const isVideo =
    mime === 'video/mp4' ||
    mime === 'video/quicktime' ||
    (!mime && (ext === 'mp4' || ext === 'mov'));
  if (isVideo) {
    if (file.size <= 0) return { ok: false, reason: '影片檔案為空' };
    if (file.size > IG_VIDEO_MAX_BYTES) return { ok: false, reason: '影片上限 50MB(R2 暫存限制)' };
    return { ok: true, mediaType: 'REELS' };
  }

  if (mime.startsWith('image/') || ['png', 'gif', 'webp', 'bmp', 'tiff'].includes(ext)) {
    return { ok: false, reason: 'Instagram API 圖片僅接受 JPEG 格式(PNG/GIF/WebP 不支援,請轉為 JPG)' };
  }
  return { ok: false, reason: 'Instagram 僅支援 JPEG 圖片或 MP4/MOV 影片(Reels)' };
}

function extractRawId(text: string): string | null {
  return /"id"\s*:\s*"?(\d+)"?/.exec(text)?.[1] ?? null;
}

/** 步驟 1:建立 IG 媒體容器(圖片或 Reels)。 */
export async function createIgContainer(
  opts: {
    igUserId: string;
    pageToken: string;
    mediaType: IgMediaType;
    mediaUrl: string;
    caption?: string;
  },
  fetcher: Fetcher = fetch,
): Promise<{ containerId: string }> {
  if (!opts.mediaUrl.startsWith('https://')) {
    throw new FacebookError('invalid_file', 'Instagram mediaUrl 必須為公開 HTTPS 網址');
  }
  const trimmedCaption = (opts.caption ?? '').trim();
  if (Array.from(trimmedCaption).length > IG_CAPTION_MAX) {
    throw new FacebookError('invalid_file', `Instagram 說明上限 ${IG_CAPTION_MAX} 字`);
  }

  const body = new URLSearchParams({
    access_token: opts.pageToken,
  });
  if (opts.mediaType === 'IMAGE') {
    body.set('image_url', opts.mediaUrl);
  } else {
    body.set('media_type', 'REELS');
    body.set('video_url', opts.mediaUrl);
  }
  if (trimmedCaption) {
    body.set('caption', trimmedCaption);
  }

  const resp = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(opts.igUserId)}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const text = await resp.text();
  if (!resp.ok) throw fromGraphResponse(resp.status, text);
  const containerId = extractRawId(text);
  if (!containerId) {
    throw new FacebookError('parse', `instagram create container missing id: ${text.slice(0, 160)}`);
  }
  return { containerId };
}

/** 步驟 2:查詢 IG 容器處理進度(status_code)。 */
export async function getIgContainerStatus(
  opts: { containerId: string; pageToken: string },
  fetcher: Fetcher = fetch,
): Promise<{ status: ContainerPollStatus; errorMessage: string | null }> {
  const params = new URLSearchParams({
    fields: 'status_code,status',
    access_token: opts.pageToken,
  });
  const resp = await fetcher(
    `${FB_GRAPH_BASE}/${encodeURIComponent(opts.containerId)}?${params.toString()}`,
  );
  const text = await resp.text();
  if (!resp.ok) throw fromGraphResponse(resp.status, text);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new FacebookError('parse', `instagram status non-json: ${text.slice(0, 160)}`);
  }
  const raw = typeof data.status_code === 'string' ? data.status_code.toUpperCase() : 'UNKNOWN';
  const valid: ReadonlySet<string> = new Set([
    'IN_PROGRESS',
    'FINISHED',
    'PUBLISHED',
    'ERROR',
    'EXPIRED',
  ]);
  const status = (valid.has(raw) ? raw : 'UNKNOWN') as ContainerPollStatus;
  const statusDetail = typeof data.status === 'string' && data.status ? data.status : null;
  const errorMessage = status === 'ERROR' || status === 'EXPIRED' ? statusDetail : null;
  return { status, errorMessage };
}

/** 步驟 3:發佈已就緒的 IG 容器。 */
export async function publishIgContainer(
  opts: { igUserId: string; pageToken: string; creationId: string },
  fetcher: Fetcher = fetch,
): Promise<{ mediaId: string }> {
  const body = new URLSearchParams({
    creation_id: opts.creationId,
    access_token: opts.pageToken,
  });
  const resp = await fetcher(`${FB_GRAPH_BASE}/${encodeURIComponent(opts.igUserId)}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const text = await resp.text();
  if (!resp.ok) throw fromGraphResponse(resp.status, text);
  const mediaId = extractRawId(text);
  if (!mediaId) {
    throw new FacebookError('parse', `instagram publish missing id: ${text.slice(0, 160)}`);
  }
  return { mediaId };
}

const DEFAULT_POLL_DELAYS_MS = [1500, 2500, 4000, 5000, 6000];

/**
 * 通用容器輪詢器(Instagram 與 Threads 共用):
 * 依退避間隔反覆查詢狀態,直到 FINISHED / PUBLISHED(回傳)或 ERROR / EXPIRED / 逾時(拋錯)。
 */
export async function waitForContainerReady(
  check: () => Promise<{ status: string; errorMessage: string | null }>,
  opts: {
    maxAttempts?: number;
    delaysMs?: readonly number[];
    sleep?: (ms: number) => Promise<void>;
    onPoll?: (attempt: number, status: string) => void;
  } = {},
): Promise<'FINISHED' | 'PUBLISHED'> {
  const maxAttempts = opts.maxAttempts ?? 20;
  const delays = opts.delaysMs ?? DEFAULT_POLL_DELAYS_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await check();
    const st = res.status.toUpperCase();
    opts.onPoll?.(attempt, st);
    if (st === 'FINISHED' || st === 'PUBLISHED') return st;
    if (st === 'ERROR' || st === 'EXPIRED') {
      throw new Error(res.errorMessage || `媒體容器處理失敗(${st})`);
    }
    if (attempt < maxAttempts) {
      const waitMs = delays[Math.min(attempt - 1, delays.length - 1)] ?? 5000;
      await sleep(waitMs);
    }
  }
  throw new Error('媒體處理逾時,請稍後重試');
}
