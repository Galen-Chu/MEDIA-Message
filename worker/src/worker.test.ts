import { describe, expect, it } from 'vitest';
import { STAGING_TTL_MS } from './config';
import { createWorkerHandler } from './index';
import { saveThreadsToken } from './threads/oauth';
import type { Env, KVLike, R2BucketLike, R2ObjectBodyLike, R2ObjectLike, R2PutOptionsLike } from './types';

function createFakeR2(): R2BucketLike & { store: Map<string, { bytes: Uint8Array; meta: R2ObjectLike }> } {
  const store = new Map<string, { bytes: Uint8Array; meta: R2ObjectLike }>();
  return {
    store,
    async put(key, value, options?: R2PutOptionsLike) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = new Uint8Array(value);
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else if (typeof value === 'string') bytes = new TextEncoder().encode(value);
      else if (value instanceof Blob) bytes = new Uint8Array(await value.arrayBuffer());
      else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      else throw new Error('unsupported value type');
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
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
    async list(options) {
      const prefix = options?.prefix ?? '';
      return {
        objects: Array.from(store.values())
          .map((v) => v.meta)
          .filter((m) => m.key.startsWith(prefix)),
        truncated: false,
      };
    },
  };
}

function createFakeKv(): KVLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async get(k) {
      return map.get(k) ?? null;
    },
    async put(k, v) {
      map.set(k, v);
    },
    async delete(k) {
      map.delete(k);
    },
  };
}

const TEST_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('MEDIA-Message M3 Worker 端點整合測試', () => {
  const baseNow = 1_760_000_000_000;

  it('/health 與 CORS 預檢正常回報 R2 與 Threads 組態狀態', async () => {
    const r2 = createFakeR2();
    const kv = createFakeKv();
    const env: Env = {
      STAGING: r2,
      TOKENS: kv,
      FRONTEND_URL: 'https://galen-chu.github.io/MEDIA-Message',
      THREADS_CLIENT_ID: 'cid',
      THREADS_CLIENT_SECRET: 'csec',
      TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY,
    };
    const worker = createWorkerHandler(undefined, () => baseNow);

    const opt = await worker.fetch(new Request('https://w.example/api/staging/upload', { method: 'OPTIONS' }), env);
    expect(opt.status).toBe(204);
    expect(opt.headers.get('Access-Control-Allow-Origin')).toBe('https://galen-chu.github.io');

    const health = await worker.fetch(new Request('https://w.example/health'), env);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, r2Configured: true, threadsConfigured: true });
  });

  it('R2 暫存完整流程:上傳 → GET/HEAD /m/<key> → DELETE 發完即刪;逾時回 410 並清除', async () => {
    let now = baseNow;
    const r2 = createFakeR2();
    const env: Env = {
      STAGING: r2,
      FRONTEND_URL: 'https://galen-chu.github.io/MEDIA-Message',
      WORKER_API_KEY: 'secret-api-key',
    };
    const worker = createWorkerHandler(undefined, () => now);

    // 未帶 WORKER_API_KEY → 401
    const unauth = await worker.fetch(
      new Request('https://w.example/api/staging/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: new Uint8Array([0xff, 0xd8, 0xff]),
      }),
      env,
    );
    expect(unauth.status).toBe(401);

    // 帶正確 Bearer key 上傳 JPEG
    const uploadResp = await worker.fetch(
      new Request('https://w.example/api/staging/upload', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer secret-api-key',
          'Content-Type': 'image/jpeg',
        },
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      }),
      env,
    );
    expect(uploadResp.status).toBe(201);
    const uploaded = (await uploadResp.json()) as {
      key: string;
      url: string;
      deleteToken: string;
      expiresAt: number;
    };
    expect(uploaded.url).toBe(`https://w.example/m/${uploaded.key}`);

    // Meta 爬蟲公開 HEAD / GET 不需 WORKER_API_KEY
    const headResp = await worker.fetch(new Request(uploaded.url, { method: 'HEAD' }), env);
    expect(headResp.status).toBe(200);
    expect(headResp.headers.get('Content-Type')).toBe('image/jpeg');
    expect(headResp.headers.get('Cache-Control')).toBe('no-store');
    expect(headResp.headers.get('X-Robots-Tag')).toContain('noindex');

    const getResp = await worker.fetch(new Request(uploaded.url, { method: 'GET' }), env);
    expect(getResp.status).toBe(200);
    expect((await getResp.arrayBuffer()).byteLength).toBe(4);

    // 憑 X-Delete-Token 立即刪除
    const delResp = await worker.fetch(
      new Request(`https://w.example/api/staging/${uploaded.key}`, {
        method: 'DELETE',
        headers: {
          Authorization: 'Bearer secret-api-key',
          'X-Delete-Token': uploaded.deleteToken,
        },
      }),
      env,
    );
    expect(delResp.status).toBe(200);
    expect(r2.store.size).toBe(0);

    // 再次上傳並模擬逾時 15 分鐘 → GET /m/<key> 回 410 且自動清除 R2
    const upload2 = await worker.fetch(
      new Request('https://w.example/api/staging/upload', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer secret-api-key',
          'Content-Type': 'image/png',
        },
        body: new Uint8Array([1, 2, 3]),
      }),
      env,
    );
    const u2 = (await upload2.json()) as { url: string; key: string };
    expect(r2.store.size).toBe(1);
    now = baseNow + STAGING_TTL_MS + 1000;
    const expiredResp = await worker.fetch(new Request(u2.url), env);
    expect(expiredResp.status).toBe(410);
    expect(r2.store.size).toBe(0);
  });

  it('POST /api/threads/publish 無論成功或失敗都在 finally 必刪對應 R2 暫存檔', async () => {
    const r2 = createFakeR2();
    const kv = createFakeKv();
    const env: Env = {
      STAGING: r2,
      TOKENS: kv,
      FRONTEND_URL: 'https://galen-chu.github.io/MEDIA-Message',
      THREADS_CLIENT_ID: 'cid',
      THREADS_CLIENT_SECRET: 'csec',
      TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY,
    };
    const installId = 'inst_test_123456';
    await saveThreadsToken(
      kv,
      installId,
      { accessToken: 'TH_LONG', userId: '25000000000000001', expiresAt: baseNow + 30 * 86_400_000 },
      TEST_ENC_KEY,
    );

    // 情境 A:發佈成功 → 刪除 R2 暫存檔
    const workerOk = createWorkerHandler(
      async () => new Response('{"id":180000000000000088}', { status: 200 }),
      () => baseNow,
    );
    const up1 = (await (
      await workerOk.fetch(
        new Request('https://w.example/api/staging/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: new Uint8Array([1, 2, 3]),
        }),
        env,
      )
    ).json()) as { key: string; deleteToken: string };
    expect(r2.store.size).toBe(1);

    const pubOk = await workerOk.fetch(
      new Request('https://w.example/api/threads/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installId,
          creationId: '179000000000000009',
          stagingKey: up1.key,
          deleteToken: up1.deleteToken,
        }),
      }),
      env,
    );
    expect(pubOk.status).toBe(200);
    expect(await pubOk.json()).toEqual({ postId: '180000000000000088', stagingDeleted: true });
    expect(r2.store.size).toBe(0);

    // 情境 B:Meta 回錯誤 500 → finally 仍必刪 R2 暫存檔
    const workerFail = createWorkerHandler(
      async () => new Response('{"error":{"message":"Publish failed"}}', { status: 500 }),
      () => baseNow,
    );
    const up2 = (await (
      await workerFail.fetch(
        new Request('https://w.example/api/staging/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: new Uint8Array([4, 5, 6]),
        }),
        env,
      )
    ).json()) as { key: string; deleteToken: string };
    expect(r2.store.size).toBe(1);

    const pubFail = await workerFail.fetch(
      new Request('https://w.example/api/threads/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installId,
          creationId: '179000000000000010',
          stagingKey: up2.key,
          deleteToken: up2.deleteToken,
        }),
      }),
      env,
    );
    expect(pubFail.status).toBe(500);
    expect(r2.store.size).toBe(0);
  });

  it('scheduled cron 掃描清除超過 TTL 的殘留物件', async () => {
    let now = baseNow;
    const r2 = createFakeR2();
    const env: Env = { STAGING: r2, FRONTEND_URL: 'https://galen-chu.github.io/MEDIA-Message' };
    const worker = createWorkerHandler(undefined, () => now);

    await worker.fetch(
      new Request('https://w.example/api/staging/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4' },
        body: new Uint8Array([7, 8, 9]),
      }),
      env,
    );
    expect(r2.store.size).toBe(1);

    now = baseNow + STAGING_TTL_MS + 5_000;
    const swept = await worker.scheduled({}, env);
    expect(swept).toEqual({ scanned: 1, deleted: 1 });
    expect(r2.store.size).toBe(0);
  });
});
