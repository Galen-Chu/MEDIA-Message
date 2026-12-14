/**
 * MEDIA-Message M3 Cloudflare Worker 入口:
 * 1. R2 短期暫存圖床(供 Instagram Graph API & Threads API 抓取):
 *    - POST /api/staging/upload    上傳圖片/影片至 R2,回傳公開 URL + deleteToken + 15 分鐘到期時間
 *    - GET|HEAD /m/<key>           公開只讀媒體端點(供 Meta 爬蟲抓檔;逾 15 分鐘即刪並回 410)
 *    - DELETE /api/staging/<key>   憑 X-Delete-Token 立即刪除(發完即刪)
 * 2. Threads 媒體發佈代理(OAuth secret 留存 Worker,KV AES-GCM 加密存 token):
 *    - GET /auth/threads/start
 *    - GET /auth/threads/callback
 *    - GET /api/threads/status
 *    - POST /api/threads/disconnect
 *    - POST /api/threads/container
 *    - GET /api/threads/container
 *    - POST /api/threads/publish   發佈容器並於 finally 必刪對應 R2 暫存檔
 * 3. Cron 備援清掃(`scheduled`):
 *    - 每小時掃描 `tmp/` 清光任何超過 15 分鐘未刪的暫存檔
 */
import { INSTALL_ID_RE } from './config';
import {
  deleteStagingMedia,
  getStagingMedia,
  putStagingMedia,
  sweepExpiredStaging,
  validateStagingUpload,
} from './staging/r2';
import { hmacHex, timingSafeEqualStr } from './store/crypto';
import {
  buildAuthorizeUrl,
  deleteThreadsToken,
  exchangeCode,
  exchangeLongLived,
  getValidThreadsToken,
  parseState,
  saveThreadsToken,
  serializeState,
  type Fetcher,
} from './threads/oauth';
import {
  createMediaContainer,
  getContainerStatus,
  publishContainer,
  ThreadsApiError,
  type ThreadsMediaType,
} from './threads/publish';
import type { Env } from './types';

function allowedOrigin(env: Env): string {
  try {
    return new URL(env.FRONTEND_URL).origin;
  } catch {
    return '*';
  }
}

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(env),
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Delete-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(body: unknown, status: number, env: Env): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
    },
  });
}

function isThreadsConfigured(env: Env): boolean {
  return Boolean(
    env.TOKENS &&
      env.THREADS_CLIENT_ID &&
      env.THREADS_CLIENT_SECRET &&
      env.TOKEN_ENCRYPTION_KEY &&
      env.TOKEN_ENCRYPTION_KEY.length === 64,
  );
}

function checkApiKey(request: Request, env: Env): boolean {
  const configured = env.WORKER_API_KEY?.trim();
  if (!configured) return true;
  const auth = request.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  return token.length > 0 && timingSafeEqualStr(token, configured);
}

function validInstallId(id: string | null | undefined): id is string {
  return typeof id === 'string' && INSTALL_ID_RE.test(id);
}

function redirectToFrontend(env: Env, query: string): Response {
  const base = env.FRONTEND_URL.replace(/\/+$/, '');
  return Response.redirect(`${base}/#media?${query}`, 302);
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createWorkerHandler(fetcher: Fetcher = fetch, nowFn: () => number = () => Date.now()) {
  async function handleFetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    // 1. 健康檢查
    if (method === 'GET' && pathname === '/health') {
      return jsonResponse(
        {
          ok: true,
          r2Configured: Boolean(env.STAGING),
          threadsConfigured: isThreadsConfigured(env),
        },
        200,
        env,
      );
    }

    // 2. 公開暫存媒體只讀端點(供 Meta 伺服器抓檔;GET / HEAD 皆支援)
    if ((method === 'GET' || method === 'HEAD') && pathname.startsWith('/m/')) {
      if (!env.STAGING) return new Response('staging not configured', { status: 503 });
      const key = decodeURIComponent(pathname.slice(3));
      const outcome = await getStagingMedia(env.STAGING, key, nowFn());
      if (outcome.status === 'expired') {
        return new Response('staging media expired', {
          status: 410,
          headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
        });
      }
      if (outcome.status === 'not_found') {
        return new Response('not found', {
          status: 404,
          headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
        });
      }
      const headers = new Headers({
        'Content-Type': outcome.object.httpMetadata?.contentType ?? 'application/octet-stream',
        'Content-Length': String(outcome.object.size),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }
      const body = outcome.object.body ?? (await outcome.object.arrayBuffer());
      return new Response(body, { status: 200, headers });
    }

    // 3. Threads OAuth 瀏覽器跳轉端點(無 Bearer header)
    if (method === 'GET' && pathname === '/auth/threads/start') {
      if (!isThreadsConfigured(env)) {
        return jsonResponse({ error: 'threads_not_configured' }, 503, env);
      }
      const installId = url.searchParams.get('install');
      if (!validInstallId(installId)) {
        return jsonResponse({ error: 'invalid_install_id' }, 400, env);
      }
      const hmac = await hmacHex(installId, env.TOKEN_ENCRYPTION_KEY!);
      const state = serializeState(installId, hmac);
      const redirectUri = `${url.origin}/auth/threads/callback`;
      return Response.redirect(
        buildAuthorizeUrl({
          clientId: env.THREADS_CLIENT_ID!,
          redirectUri,
          state,
        }),
        302,
      );
    }

    if (method === 'GET' && pathname === '/auth/threads/callback') {
      if (!isThreadsConfigured(env)) {
        return redirectToFrontend(env, 'threads=error&reason=not_configured');
      }
      const oauthErr = url.searchParams.get('error');
      if (oauthErr) {
        return redirectToFrontend(env, `threads=error&reason=${encodeURIComponent(oauthErr)}`);
      }
      const code = url.searchParams.get('code') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const dot = state.lastIndexOf('.');
      const candidateInstall = dot > 0 ? state.slice(0, dot) : '';
      if (!code || !validInstallId(candidateInstall)) {
        return redirectToFrontend(env, 'threads=error&reason=invalid_state');
      }
      const expectedHmac = await hmacHex(candidateInstall, env.TOKEN_ENCRYPTION_KEY!);
      const parsed = parseState(state, expectedHmac);
      if (!parsed.ok) {
        return redirectToFrontend(env, 'threads=error&reason=invalid_state');
      }
      try {
        const redirectUri = `${url.origin}/auth/threads/callback`;
        const short = await exchangeCode(
          {
            code,
            clientId: env.THREADS_CLIENT_ID!,
            clientSecret: env.THREADS_CLIENT_SECRET!,
            redirectUri,
          },
          fetcher,
        );
        const long = await exchangeLongLived(
          { accessToken: short.accessToken, clientSecret: env.THREADS_CLIENT_SECRET! },
          fetcher,
        );
        const now = nowFn();
        await saveThreadsToken(
          env.TOKENS!,
          parsed.installId,
          {
            accessToken: long.accessToken,
            userId: short.userId,
            expiresAt: long.expiresIn > 0 ? now + long.expiresIn * 1000 : 0,
          },
          env.TOKEN_ENCRYPTION_KEY!,
        );
        return redirectToFrontend(env, 'threads=connected');
      } catch {
        return redirectToFrontend(env, 'threads=error&reason=token_exchange_failed');
      }
    }

    // 4. 以下 /api/* 端點皆受選用 WORKER_API_KEY 保護
    if (pathname.startsWith('/api/')) {
      if (!checkApiKey(request, env)) {
        return jsonResponse({ error: 'unauthorized' }, 401, env);
      }
    }

    // 4a. R2 暫存上傳
    if (method === 'POST' && pathname === '/api/staging/upload') {
      if (!env.STAGING) return jsonResponse({ error: 'staging_not_configured' }, 503, env);

      const reqContentType = request.headers.get('Content-Type') ?? '';
      let data: ArrayBuffer;
      let mediaType: string;

      if (reqContentType.toLowerCase().includes('multipart/form-data')) {
        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return jsonResponse({ error: 'invalid_multipart' }, 400, env);
        }
        const entry = form.get('file');
        if (!entry || typeof entry === 'string') {
          return jsonResponse({ error: 'missing_file' }, 400, env);
        }
        mediaType = entry.type || '';
        data = await entry.arrayBuffer();
      } else {
        mediaType = reqContentType;
        data = await request.arrayBuffer();
      }

      const check = validateStagingUpload(mediaType, data.byteLength);
      if (!check.ok) {
        return jsonResponse({ error: check.error }, check.status, env);
      }

      const stored = await putStagingMedia(env.STAGING, {
        data,
        contentType: check.contentType,
        ext: check.ext,
        kind: check.kind,
        now: nowFn(),
      });

      return jsonResponse(
        {
          key: stored.key,
          url: `${url.origin}/m/${stored.key}`,
          deleteToken: stored.deleteToken,
          expiresAt: stored.expiresAt,
          contentType: stored.contentType,
          size: stored.size,
          kind: stored.kind,
        },
        201,
        env,
      );
    }

    // 4b. R2 暫存立即刪除(發完即刪)
    if (method === 'DELETE' && pathname.startsWith('/api/staging/')) {
      if (!env.STAGING) return jsonResponse({ error: 'staging_not_configured' }, 503, env);
      const key = decodeURIComponent(pathname.slice('/api/staging/'.length));
      const deleteToken = request.headers.get('X-Delete-Token') ?? '';
      const outcome = await deleteStagingMedia(env.STAGING, key, deleteToken);
      if (outcome === 'forbidden') return jsonResponse({ error: 'invalid_delete_token' }, 403, env);
      if (outcome === 'not_found') return jsonResponse({ error: 'not_found' }, 404, env);
      return jsonResponse({ deleted: true, key }, 200, env);
    }

    // 4c. Threads 連線狀態
    if (method === 'GET' && pathname === '/api/threads/status') {
      const configured = isThreadsConfigured(env);
      const installId = url.searchParams.get('install');
      if (!configured || !validInstallId(installId)) {
        return jsonResponse({ configured, connected: false }, 200, env);
      }
      const token = await getValidThreadsToken(
        env.TOKENS!,
        installId,
        env.TOKEN_ENCRYPTION_KEY!,
        fetcher,
        nowFn(),
      );
      if (!token) {
        return jsonResponse({ configured, connected: false }, 200, env);
      }
      return jsonResponse(
        { configured, connected: true, userId: token.userId, expiresAt: token.expiresAt },
        200,
        env,
      );
    }

    // 4d. Threads 中斷連線
    if (method === 'POST' && pathname === '/api/threads/disconnect') {
      if (!isThreadsConfigured(env)) return jsonResponse({ error: 'threads_not_configured' }, 503, env);
      const body = await readJsonBody(request);
      const installId = typeof body?.installId === 'string' ? body.installId : null;
      if (!validInstallId(installId)) return jsonResponse({ error: 'invalid_install_id' }, 400, env);
      await deleteThreadsToken(env.TOKENS!, installId);
      return jsonResponse({ ok: true }, 200, env);
    }

    // 4e. Threads 建立媒體容器
    if (method === 'POST' && pathname === '/api/threads/container') {
      if (!isThreadsConfigured(env)) return jsonResponse({ error: 'threads_not_configured' }, 503, env);
      const body = await readJsonBody(request);
      const installId = typeof body?.installId === 'string' ? body.installId : null;
      if (!validInstallId(installId)) return jsonResponse({ error: 'invalid_install_id' }, 400, env);
      const token = await getValidThreadsToken(
        env.TOKENS!,
        installId,
        env.TOKEN_ENCRYPTION_KEY!,
        fetcher,
        nowFn(),
      );
      if (!token) return jsonResponse({ error: 'not_connected' }, 401, env);

      const mediaType = body?.mediaType as ThreadsMediaType;
      const mediaUrl = typeof body?.mediaUrl === 'string' ? body.mediaUrl : '';
      const text = typeof body?.text === 'string' ? body.text : undefined;

      try {
        const result = await createMediaContainer(
          { userId: token.userId, accessToken: token.accessToken, mediaType, mediaUrl, text },
          fetcher,
        );
        return jsonResponse(result, 200, env);
      } catch (err) {
        if (err instanceof ThreadsApiError) {
          return jsonResponse({ error: err.message }, err.status, env);
        }
        return jsonResponse({ error: 'threads_container_failed' }, 502, env);
      }
    }

    // 4f. Threads 查詢容器處理狀態
    if (method === 'GET' && pathname === '/api/threads/container') {
      if (!isThreadsConfigured(env)) return jsonResponse({ error: 'threads_not_configured' }, 503, env);
      const installId = url.searchParams.get('install');
      const containerId = url.searchParams.get('containerId') ?? '';
      if (!validInstallId(installId)) return jsonResponse({ error: 'invalid_install_id' }, 400, env);
      if (!containerId) return jsonResponse({ error: 'missing_container_id' }, 400, env);

      const token = await getValidThreadsToken(
        env.TOKENS!,
        installId,
        env.TOKEN_ENCRYPTION_KEY!,
        fetcher,
        nowFn(),
      );
      if (!token) return jsonResponse({ error: 'not_connected' }, 401, env);

      try {
        const status = await getContainerStatus(
          { containerId, accessToken: token.accessToken },
          fetcher,
        );
        return jsonResponse(status, 200, env);
      } catch (err) {
        if (err instanceof ThreadsApiError) {
          return jsonResponse({ error: err.message }, err.status, env);
        }
        return jsonResponse({ error: 'threads_status_failed' }, 502, env);
      }
    }

    // 4g. Threads 發佈容器(並在 finally 必刪對應 R2 暫存檔——雙重防線「發完即刪」)
    if (method === 'POST' && pathname === '/api/threads/publish') {
      if (!isThreadsConfigured(env)) return jsonResponse({ error: 'threads_not_configured' }, 503, env);
      const body = await readJsonBody(request);
      const installId = typeof body?.installId === 'string' ? body.installId : null;
      const creationId = typeof body?.creationId === 'string' ? body.creationId : '';
      const stagingKey = typeof body?.stagingKey === 'string' ? body.stagingKey : '';
      const deleteToken = typeof body?.deleteToken === 'string' ? body.deleteToken : '';

      const cleanupStaging = async (): Promise<boolean> => {
        if (!env.STAGING || !stagingKey || !deleteToken) return false;
        try {
          const r = await deleteStagingMedia(env.STAGING, stagingKey, deleteToken);
          return r === 'deleted';
        } catch {
          return false;
        }
      };

      if (!validInstallId(installId)) {
        await cleanupStaging();
        return jsonResponse({ error: 'invalid_install_id' }, 400, env);
      }
      if (!creationId) {
        await cleanupStaging();
        return jsonResponse({ error: 'missing_creation_id' }, 400, env);
      }

      const token = await getValidThreadsToken(
        env.TOKENS!,
        installId,
        env.TOKEN_ENCRYPTION_KEY!,
        fetcher,
        nowFn(),
      );
      if (!token) {
        await cleanupStaging();
        return jsonResponse({ error: 'not_connected' }, 401, env);
      }

      let publishResult: { postId: string } | null = null;
      let publishError: Response | null = null;
      try {
        publishResult = await publishContainer(
          { userId: token.userId, accessToken: token.accessToken, creationId },
          fetcher,
        );
      } catch (err) {
        if (err instanceof ThreadsApiError) {
          publishError = jsonResponse({ error: err.message }, err.status, env);
        } else {
          publishError = jsonResponse({ error: 'threads_publish_failed' }, 502, env);
        }
      } finally {
        // 無論發佈成功或失敗,只要帶了暫存憑證都立刻刪除 R2 暫存檔
        const deleted = await cleanupStaging();
        if (publishResult) {
          publishError = jsonResponse({ postId: publishResult.postId, stagingDeleted: deleted }, 200, env);
        }
      }
      return publishError!;
    }

    return jsonResponse({ error: 'not_found' }, 404, env);
  }

  async function handleScheduled(_event: { scheduledTime?: number }, env: Env): Promise<{ scanned: number; deleted: number }> {
    if (!env.STAGING) return { scanned: 0, deleted: 0 };
    return sweepExpiredStaging(env.STAGING, nowFn());
  }

  return { fetch: handleFetch, scheduled: handleScheduled };
}

const defaultHandler = createWorkerHandler();

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return defaultHandler.fetch(request, env);
  },
  scheduled(event: { scheduledTime?: number }, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): void {
    const p = defaultHandler.scheduled(event, env);
    if (ctx?.waitUntil) ctx.waitUntil(p);
  },
};
