/**
 * Google Identity Services(token model)載入與 YouTube 授權(獨立版,零依賴 Gmail)。
 * - script 採動態注入(未連線/示範模式建置完全不觸碰 Google 網路)
 * - access token 只回傳給呼叫端(useYoutube 存 useRef),任何地方都不落地
 * - 中斷連線即呼叫 google.accounts.oauth2.revokeToken(最佳努力)
 */
import { GIS_SCRIPT_URL, YOUTUBE_CLIENT_ID, YOUTUBE_UPLOAD_SCOPE } from './config';
import { YoutubeError } from './errors';

export interface GisTokenResponse {
  access_token: string;
  expires_in: number;
  scope?: string;
  token_type?: string;
}

export type GisPrompt = '' | 'consent' | 'select_account';

interface TokenError {
  type: string;
  message?: string;
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}

interface GoogleOauth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback?: (resp: GisTokenResponse & { error?: string }) => void;
    error_callback?: (err: TokenError) => void;
  }): TokenClient;
  revokeToken(token: string): void;
}

function oauth2(): GoogleOauth2 | undefined {
  return (globalThis as { google?: { accounts?: { oauth2?: GoogleOauth2 } } }).google?.accounts
    ?.oauth2;
}

const GIS_LOAD_TIMEOUT_MS = 10_000;
let scriptPromise: Promise<void> | null = null;

/** 惰性載入 GIS script(冪等;逾時/失敗重試時可重新載入)。 */
export function loadGisScript(): Promise<void> {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined' || !window.document) {
      scriptPromise = null;
      reject(new YoutubeError('gis_load_failed', 'no window'));
      return;
    }
    if (oauth2()) {
      resolve();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    const script = existing ?? document.createElement('script');
    const timer = window.setTimeout(() => {
      scriptPromise = null;
      reject(new YoutubeError('gis_load_failed', 'timeout'));
    }, GIS_LOAD_TIMEOUT_MS);
    script.addEventListener('load', () => {
      window.clearTimeout(timer);
      resolve();
    });
    script.addEventListener('error', () => {
      window.clearTimeout(timer);
      scriptPromise = null;
      reject(new YoutubeError('gis_load_failed', 'script error'));
    });
    if (!existing) {
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
  return scriptPromise;
}

let tokenClient: TokenClient | null = null;
let pending: { resolve: (t: GisTokenResponse) => void; reject: (e: YoutubeError) => void } | null =
  null;

function mapGisError(err: { type: string; message?: string }): YoutubeError {
  switch (err.type) {
    case 'popup_failed_to_start':
      return new YoutubeError('popup_blocked', err.message);
    case 'popup_closed':
      return new YoutubeError('cancelled', err.message);
    case 'access_denied':
      return new YoutubeError('access_denied', err.message);
    case 'network_changed':
    case 'browser_not_supported':
      return new YoutubeError('gis_load_failed', err.message);
    default:
      return new YoutubeError('unknown', err.type);
  }
}

/** 取得 YouTube access token(必須在使用者手勢有效期內呼叫)。 */
export function acquireYoutubeToken(prompt: GisPrompt): Promise<GisTokenResponse> {
  return loadGisScript().then(
    () =>
      new Promise<GisTokenResponse>((resolve, reject) => {
        const api = oauth2();
        if (!api) {
          reject(new YoutubeError('gis_load_failed'));
          return;
        }
        if (!tokenClient) {
          tokenClient = api.initTokenClient({
            client_id: YOUTUBE_CLIENT_ID,
            scope: YOUTUBE_UPLOAD_SCOPE,
            callback: (resp) => {
              if (!pending) return;
              const p = pending;
              pending = null;
              if (resp.error) {
                p.reject(mapGisError({ type: resp.error }));
                return;
              }
              p.resolve(resp);
            },
            error_callback: (err) => {
              if (!pending) return;
              const p = pending;
              pending = null;
              p.reject(mapGisError(err));
            },
          });
        }
        if (pending) {
          pending.reject(new YoutubeError('cancelled'));
          pending = null;
        }
        pending = { resolve, reject };
        tokenClient.requestAccessToken(prompt ? { prompt } : undefined);
      }),
  );
}

/** 撤銷 token(中斷連線時,最佳努力)。 */
export function revokeYoutubeToken(token: string): void {
  try {
    oauth2()?.revokeToken(token);
  } catch {
    // 撤銷失敗不影響本機登出
  }
}
