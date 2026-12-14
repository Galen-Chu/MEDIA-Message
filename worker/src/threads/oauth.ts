/**
 * Threads OAuth 與 KV 加密儲存(M3 媒管庫版):
 * - 僅申請 `threads_basic,threads_content_publish`(媒管庫專注圖影發佈,不含回覆讀取)
 * - 完整防 Meta 64-bit user_id 超過 JS 安全整數(2^53-1)失真:由原始回應文字正則抽取
 * - KV 內一律以 AES-GCM 加密存放,token 到期前 7 天自動刷新
 */
import {
  THREADS_AUTHORIZE_URL,
  THREADS_EXCHANGE_URL,
  THREADS_REFRESH_URL,
  THREADS_TOKEN_URL,
  TOKEN_REFRESH_LEAD_MS,
} from '../config';
import { aesDecrypt, aesEncrypt, timingSafeEqualStr } from '../store/crypto';
import type { KVLike } from '../types';

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export const THREADS_SCOPES = ['threads_basic', 'threads_content_publish'] as const;

export interface ThreadsToken {
  accessToken: string;
  userId: string;
  /** 長效 token 到期時間(ms epoch;0=未知,保守視為需刷新)。 */
  expiresAt: number;
}

export function tokenKvKey(installId: string): string {
  return `token:threads:${installId}`;
}

export function buildAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: THREADS_SCOPES.join(','),
    state: opts.state,
  });
  return `${THREADS_AUTHORIZE_URL}?${params.toString()}`;
}

/** state = `<installId>.<hmac>` */
export function serializeState(installId: string, hmac: string): string {
  return `${installId}.${hmac}`;
}

export function parseState(
  state: string,
  expectedHmac: string,
): { ok: true; installId: string } | { ok: false } {
  const dot = state.lastIndexOf('.');
  if (dot <= 0) return { ok: false };
  const installId = state.slice(0, dot);
  const hmac = state.slice(dot + 1);
  if (!installId || !hmac || !timingSafeEqualStr(hmac, expectedHmac)) {
    return { ok: false };
  }
  return { ok: true, installId };
}

async function readJsonText(resp: Response): Promise<{ text: string; data: Record<string, unknown> }> {
  const text = await resp.text();
  try {
    return { text, data: JSON.parse(text) as Record<string, unknown> };
  } catch {
    throw new Error(`threads oauth non-json response: ${text.slice(0, 200)}`);
  }
}

/** code → 短效 token + 完整位數 userId。 */
export async function exchangeCode(
  opts: { code: string; clientId: string; clientSecret: string; redirectUri: string },
  fetcher: Fetcher = fetch,
): Promise<{ accessToken: string; userId: string }> {
  const resp = await fetcher(THREADS_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: opts.redirectUri,
      code: opts.code,
    }).toString(),
  });
  const { text, data } = await readJsonText(resp);
  if (!resp.ok) {
    throw new Error(`threads code exchange failed: ${JSON.stringify(data).slice(0, 200)}`);
  }
  const userId = /"user_id"\s*:\s*"?(\d+)"?/.exec(text)?.[1] ?? '';
  if (typeof data.access_token !== 'string' || !userId) {
    throw new Error('threads code exchange: missing access_token/user_id');
  }
  return { accessToken: data.access_token, userId };
}

/** 短效 → 長效 token(60 天)。 */
export async function exchangeLongLived(
  opts: { accessToken: string; clientSecret: string },
  fetcher: Fetcher = fetch,
): Promise<{ accessToken: string; expiresIn: number }> {
  const params = new URLSearchParams({
    grant_type: 'th_exchange_token',
    client_secret: opts.clientSecret,
    access_token: opts.accessToken,
  });
  const resp = await fetcher(`${THREADS_EXCHANGE_URL}?${params.toString()}`);
  const { data } = await readJsonText(resp);
  if (!resp.ok || typeof data.access_token !== 'string') {
    throw new Error(`threads long-lived exchange failed: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return { accessToken: data.access_token, expiresIn: Number(data.expires_in ?? 0) };
}

/** 刷新長效 token。 */
export async function refreshToken(
  opts: { accessToken: string },
  fetcher: Fetcher = fetch,
): Promise<{ accessToken: string; expiresIn: number }> {
  const params = new URLSearchParams({
    grant_type: 'th_refresh_token',
    access_token: opts.accessToken,
  });
  const resp = await fetcher(`${THREADS_REFRESH_URL}?${params.toString()}`);
  const { data } = await readJsonText(resp);
  if (!resp.ok || typeof data.access_token !== 'string') {
    throw new Error(`threads token refresh failed: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return { accessToken: data.access_token, expiresIn: Number(data.expires_in ?? 0) };
}

export function needsRefresh(token: ThreadsToken, now = Date.now()): boolean {
  return token.expiresAt === 0 || token.expiresAt - now < TOKEN_REFRESH_LEAD_MS;
}

export async function saveThreadsToken(
  kv: KVLike,
  installId: string,
  token: ThreadsToken,
  encKey: string,
): Promise<void> {
  const ciphertext = await aesEncrypt(JSON.stringify(token), encKey);
  await kv.put(tokenKvKey(installId), ciphertext);
}

export async function loadThreadsToken(
  kv: KVLike,
  installId: string,
  encKey: string,
): Promise<ThreadsToken | null> {
  const raw = await kv.get(tokenKvKey(installId));
  if (!raw) return null;
  try {
    const plain = await aesDecrypt(raw, encKey);
    const parsed = JSON.parse(plain) as Partial<ThreadsToken>;
    if (typeof parsed.accessToken !== 'string' || typeof parsed.userId !== 'string') {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      userId: parsed.userId,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
    };
  } catch {
    return null;
  }
}

export async function deleteThreadsToken(kv: KVLike, installId: string): Promise<void> {
  await kv.delete(tokenKvKey(installId));
}

/** 讀取有效 token;若逼近到期則順手刷新並回寫 KV(刷新失敗不阻擋尚有效的舊 token)。 */
export async function getValidThreadsToken(
  kv: KVLike,
  installId: string,
  encKey: string,
  fetcher: Fetcher = fetch,
  now = Date.now(),
): Promise<ThreadsToken | null> {
  const token = await loadThreadsToken(kv, installId, encKey);
  if (!token) return null;
  if (token.expiresAt > 0 && now >= token.expiresAt) return null;
  if (needsRefresh(token, now)) {
    try {
      const refreshed = await refreshToken({ accessToken: token.accessToken }, fetcher);
      const next: ThreadsToken = {
        accessToken: refreshed.accessToken,
        userId: token.userId,
        expiresAt: refreshed.expiresIn > 0 ? now + refreshed.expiresIn * 1000 : token.expiresAt,
      };
      await saveThreadsToken(kv, installId, next, encKey);
      return next;
    } catch {
      return token;
    }
  }
  return token;
}
