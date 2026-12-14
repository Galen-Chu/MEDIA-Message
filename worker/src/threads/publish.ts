/**
 * Threads 媒體兩階段發佈(純邏輯,可注入 fetcher 測試完整請求形狀):
 * 依據官方文件(2026-12-13 查證):
 * 1. 建立容器:POST https://graph.threads.net/v1.0/{user-id}/threads
 *    - Authorization: Bearer <token>
 *    - media_type=IMAGE + image_url=<https url>(JPEG/PNG ≤8MB)
 *      或 media_type=VIDEO + video_url=<https url>(MP4/MOV)
 *    - text(選填,≤500 字)
 * 2. 查詢容器狀態:GET https://graph.threads.net/v1.0/{container-id}?fields=status,error_message
 *    - status: IN_PROGRESS | FINISHED | PUBLISHED | ERROR | EXPIRED
 * 3. 發佈容器:POST https://graph.threads.net/v1.0/{user-id}/threads_publish
 *    - creation_id=<container-id>
 *
 * 所有 Meta ID 一律從原始回應文字抽取,防止超過 2^53 的 JSON number 失真。
 */
import { THREADS_GRAPH_BASE, THREADS_TEXT_MAX } from '../config';
import type { Fetcher } from './oauth';

export type ThreadsMediaType = 'IMAGE' | 'VIDEO';

export type ThreadsContainerStatus =
  | 'IN_PROGRESS'
  | 'FINISHED'
  | 'PUBLISHED'
  | 'ERROR'
  | 'EXPIRED'
  | 'UNKNOWN';

export class ThreadsApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ThreadsApiError';
    this.status = status;
  }
}

function extractRawId(text: string): string | null {
  return /"id"\s*:\s*"?(\d+)"?/.exec(text)?.[1] ?? null;
}

function parseErrorMessage(text: string, fallback: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; error_user_msg?: string } };
    return parsed.error?.error_user_msg || parsed.error?.message || fallback;
  } catch {
    return fallback;
  }
}

/** 步驟 1:建立 IMAGE 或 VIDEO 媒體容器。 */
export async function createMediaContainer(
  opts: {
    userId: string;
    accessToken: string;
    mediaType: ThreadsMediaType;
    mediaUrl: string;
    text?: string;
  },
  fetcher: Fetcher = fetch,
): Promise<{ containerId: string }> {
  if (opts.mediaType !== 'IMAGE' && opts.mediaType !== 'VIDEO') {
    throw new ThreadsApiError(400, `不支援的 media_type: ${String(opts.mediaType)}`);
  }
  if (!opts.mediaUrl.startsWith('https://')) {
    throw new ThreadsApiError(400, 'mediaUrl 必須是公開 HTTPS 網址');
  }
  const trimmedText = (opts.text ?? '').trim();
  if (Array.from(trimmedText).length > THREADS_TEXT_MAX) {
    throw new ThreadsApiError(400, `Threads 說明上限 ${THREADS_TEXT_MAX} 字`);
  }

  const params = new URLSearchParams({
    media_type: opts.mediaType,
  });
  if (opts.mediaType === 'IMAGE') {
    params.set('image_url', opts.mediaUrl);
  } else {
    params.set('video_url', opts.mediaUrl);
  }
  if (trimmedText) {
    params.set('text', trimmedText);
  }

  const resp = await fetcher(`${THREADS_GRAPH_BASE}/${encodeURIComponent(opts.userId)}/threads`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.accessToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new ThreadsApiError(resp.status, parseErrorMessage(text, `create container failed (${resp.status})`));
  }
  const containerId = extractRawId(text);
  if (!containerId) {
    throw new ThreadsApiError(502, `threads create container: missing id (${text.slice(0, 160)})`);
  }
  return { containerId };
}

/** 步驟 2:查詢容器處理狀態(圖片約數秒、影片需等待轉碼至 FINISHED)。 */
export async function getContainerStatus(
  opts: { containerId: string; accessToken: string },
  fetcher: Fetcher = fetch,
): Promise<{ status: ThreadsContainerStatus; errorMessage: string | null }> {
  const url = `${THREADS_GRAPH_BASE}/${encodeURIComponent(opts.containerId)}?fields=status,error_message`;
  const resp = await fetcher(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${opts.accessToken}`,
    },
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new ThreadsApiError(resp.status, parseErrorMessage(text, `container status failed (${resp.status})`));
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new ThreadsApiError(502, `threads container status non-json: ${text.slice(0, 160)}`);
  }
  const rawStatus = typeof data.status === 'string' ? data.status.toUpperCase() : 'UNKNOWN';
  const validStatuses: ReadonlySet<string> = new Set([
    'IN_PROGRESS',
    'FINISHED',
    'PUBLISHED',
    'ERROR',
    'EXPIRED',
  ]);
  const status = (validStatuses.has(rawStatus) ? rawStatus : 'UNKNOWN') as ThreadsContainerStatus;
  const errorMessage = typeof data.error_message === 'string' && data.error_message ? data.error_message : null;
  return { status, errorMessage };
}

/** 步驟 3:發佈已就緒的媒體容器。 */
export async function publishContainer(
  opts: { userId: string; accessToken: string; creationId: string },
  fetcher: Fetcher = fetch,
): Promise<{ postId: string }> {
  if (!opts.creationId) {
    throw new ThreadsApiError(400, '缺少 creationId');
  }
  const resp = await fetcher(`${THREADS_GRAPH_BASE}/${encodeURIComponent(opts.userId)}/threads_publish`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.accessToken}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ creation_id: opts.creationId }).toString(),
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new ThreadsApiError(resp.status, parseErrorMessage(text, `publish container failed (${resp.status})`));
  }
  const postId = extractRawId(text);
  if (!postId) {
    throw new ThreadsApiError(502, `threads publish: missing id (${text.slice(0, 160)})`);
  }
  return { postId };
}
