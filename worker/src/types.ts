/**
 * MEDIA-Message M3 Cloudflare Worker 型別定義(零外部依賴,可於 Vitest 與 Workers runtime 共用)。
 * 只定義本 Worker 實際用到的 R2 / KV 子集介面,方便單元測試以純記憶體 fake 注入。
 */

export interface R2ObjectLike {
  key: string;
  size: number;
  uploaded?: Date;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  customMetadata?: Record<string, string>;
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2PutOptionsLike {
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  customMetadata?: Record<string, string>;
}

export interface R2ListResultLike {
  objects: R2ObjectLike[];
  truncated: boolean;
  cursor?: string;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | Blob | string,
    options?: R2PutOptionsLike,
  ): Promise<R2ObjectLike | null>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<R2ObjectLike | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<R2ListResultLike>;
}

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  /** R2 短期暫存桶(發完即刪 + 15 分鐘 TTL + 每小時 cron 清掃)。 */
  STAGING?: R2BucketLike;
  /** KV:存 Threads 加密 OAuth token(僅 Threads 代發需要)。 */
  TOKENS?: KVLike;
  /** 前端公開網址(CORS Allow-Origin 與 OAuth callback 導回目標)。 */
  FRONTEND_URL: string;
  /** Threads App ID(wrangler secret)。 */
  THREADS_CLIENT_ID?: string;
  /** Threads App Secret(wrangler secret)。 */
  THREADS_CLIENT_SECRET?: string;
  /** 32 bytes hex(64 字),加密 KV 內 Threads token + 簽發 OAuth state HMAC。 */
  TOKEN_ENCRYPTION_KEY?: string;
  /** 選用:保護 /api/* 端點的 Bearer API key(設了之後前端須帶同值)。 */
  WORKER_API_KEY?: string;
}
