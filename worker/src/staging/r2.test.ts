import { describe, expect, it } from 'vitest';
import { STAGING_IMAGE_MAX_BYTES, STAGING_TTL_MS, STAGING_VIDEO_MAX_BYTES } from '../config';
import type { R2BucketLike, R2ObjectBodyLike, R2ObjectLike, R2PutOptionsLike } from '../types';
import {
  deleteStagingMedia,
  getStagingMedia,
  isStagingExpired,
  isValidStagingKey,
  parseStagingCreatedAt,
  putStagingMedia,
  sweepExpiredStaging,
  validateStagingUpload,
} from './r2';

/** 純記憶體假 R2 bucket,供單元測試完整驗證上傳/讀取/刪除/逾時清掃。 */
export function createFakeR2(): R2BucketLike & { store: Map<string, { bytes: Uint8Array; meta: R2ObjectLike }> } {
  const store = new Map<string, { bytes: Uint8Array; meta: R2ObjectLike }>();

  const bucket: R2BucketLike & { store: typeof store } = {
    store,
    async put(key, value, options?: R2PutOptionsLike) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) {
        bytes = new Uint8Array(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof Blob) {
        bytes = new Uint8Array(await value.arrayBuffer());
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      } else {
        throw new Error('unsupported value type in fake R2');
      }
      const meta: R2ObjectLike = {
        key,
        size: bytes.byteLength,
        uploaded: new Date(),
        httpMetadata: options?.httpMetadata,
        customMetadata: options?.customMetadata,
      };
      store.set(key, { bytes, meta });
      return meta;
    },
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      const bodyObj: R2ObjectBodyLike = {
        ...entry.meta,
        body: null,
        async arrayBuffer() {
          return entry.bytes.slice().buffer;
        },
      };
      return bodyObj;
    },
    async head(key) {
      return store.get(key)?.meta ?? null;
    },
    async delete(keys) {
      const arr = Array.isArray(keys) ? keys : [keys];
      for (const k of arr) store.delete(k);
    },
    async list(options) {
      const prefix = options?.prefix ?? '';
      const matched = Array.from(store.values())
        .map((v) => v.meta)
        .filter((m) => m.key.startsWith(prefix));
      return { objects: matched, truncated: false };
    },
  };
  return bucket;
}

describe('validateStagingUpload(白名單 MIME 與大小上限)', () => {
  it('接受 JPEG/PNG(≤8MB)與 MP4/MOV(≤50MB)', () => {
    expect(validateStagingUpload('image/jpeg', 1024)).toMatchObject({ ok: true, ext: 'jpg', kind: 'image' });
    expect(validateStagingUpload('image/png; charset=binary', 2048)).toMatchObject({ ok: true, ext: 'png', kind: 'image' });
    expect(validateStagingUpload('video/mp4', 10_000_000)).toMatchObject({ ok: true, ext: 'mp4', kind: 'video' });
    expect(validateStagingUpload('video/quicktime', STAGING_VIDEO_MAX_BYTES)).toMatchObject({ ok: true, ext: 'mov', kind: 'video' });
  });

  it('拒絕 HTML/SVG/非白名單 MIME 與超量或空檔', () => {
    expect(validateStagingUpload('text/html', 100)).toMatchObject({ ok: false, status: 415 });
    expect(validateStagingUpload('image/svg+xml', 100)).toMatchObject({ ok: false, status: 415 });
    expect(validateStagingUpload('image/jpeg', 0)).toMatchObject({ ok: false, status: 400 });
    expect(validateStagingUpload('image/jpeg', STAGING_IMAGE_MAX_BYTES + 1)).toMatchObject({ ok: false, status: 413 });
    expect(validateStagingUpload('video/mp4', STAGING_VIDEO_MAX_BYTES + 1)).toMatchObject({ ok: false, status: 413 });
  });
});

describe('R2 短期暫存生命週期(發完即刪 + 15 分鐘 TTL + Cron 清掃)', () => {
  const baseNow = 1_760_000_000_000;

  it('上傳 → 讀取 → 憑正確 deleteToken 立即刪除', async () => {
    const r2 = createFakeR2();
    const put = await putStagingMedia(r2, {
      data: new Uint8Array([1, 2, 3, 4]),
      contentType: 'image/jpeg',
      ext: 'jpg',
      kind: 'image',
      now: baseNow,
    });
    expect(isValidStagingKey(put.key)).toBe(true);
    expect(parseStagingCreatedAt(put.key)).toBe(baseNow);
    expect(put.expiresAt).toBe(baseNow + STAGING_TTL_MS);
    expect(isStagingExpired(put.key, baseNow + 60_000)).toBe(false);

    // R2 metadata 只存 deleteToken 雜湊,不存明文
    const storedMeta = r2.store.get(put.key)!.meta.customMetadata!;
    expect(storedMeta.deleteTokenHash).toBeTruthy();
    expect(storedMeta.deleteTokenHash).not.toBe(put.deleteToken);

    const got = await getStagingMedia(r2, put.key, baseNow + 60_000);
    expect(got.status).toBe('ok');

    // 錯誤 token 拒刪(403),物件仍在
    expect(await deleteStagingMedia(r2, put.key, 'wrong-token-000000000000')).toBe('forbidden');
    expect(r2.store.has(put.key)).toBe(true);

    // 正確 token 立即刪除
    expect(await deleteStagingMedia(r2, put.key, put.deleteToken)).toBe('deleted');
    expect(r2.store.has(put.key)).toBe(false);
    expect(await deleteStagingMedia(r2, put.key, put.deleteToken)).toBe('not_found');
  });

  it('超過 15 分鐘 TTL 讀取時自動刪除並回 expired', async () => {
    const r2 = createFakeR2();
    const put = await putStagingMedia(r2, {
      data: new Uint8Array([9, 8, 7]),
      contentType: 'image/png',
      ext: 'png',
      kind: 'image',
      now: baseNow,
    });
    expect(r2.store.has(put.key)).toBe(true);

    const outcome = await getStagingMedia(r2, put.key, baseNow + STAGING_TTL_MS);
    expect(outcome.status).toBe('expired');
    expect(r2.store.has(put.key)).toBe(false);
  });

  it('cron sweepExpiredStaging 只清過期暫存檔、保留仍在 TTL 內的物件', async () => {
    const r2 = createFakeR2();
    const oldObj = await putStagingMedia(r2, {
      data: new Uint8Array([1]),
      contentType: 'image/jpeg',
      ext: 'jpg',
      kind: 'image',
      now: baseNow - STAGING_TTL_MS - 1_000,
    });
    const freshObj = await putStagingMedia(r2, {
      data: new Uint8Array([2]),
      contentType: 'video/mp4',
      ext: 'mp4',
      kind: 'video',
      now: baseNow - 60_000,
    });

    const summary = await sweepExpiredStaging(r2, baseNow);
    expect(summary).toEqual({ scanned: 2, deleted: 1 });
    expect(r2.store.has(oldObj.key)).toBe(false);
    expect(r2.store.has(freshObj.key)).toBe(true);
  });
});
