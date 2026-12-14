/**
 * M3 暫存與 Threads Worker 組態(未設 env = 降級建置,不影響既有 FB/YouTube 功能與 E2E)。
 */

export const MEDIA_WORKER_BASE = (import.meta.env.VITE_MEDIA_WORKER_BASE ?? '')
  .trim()
  .replace(/\/+$/, '');

export const MEDIA_WORKER_API_KEY = (import.meta.env.VITE_MEDIA_WORKER_API_KEY ?? '').trim();

export const MEDIA_WORKER_ENABLED = MEDIA_WORKER_BASE.length > 0;

/** 組合呼叫 Worker `/api/*` 所需標頭(若有設 API key 則自動附帶 Bearer)。 */
export function buildWorkerHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (MEDIA_WORKER_API_KEY) {
    headers.Authorization = `Bearer ${MEDIA_WORKER_API_KEY}`;
  }
  return headers;
}
