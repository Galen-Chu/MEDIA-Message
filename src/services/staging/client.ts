/**
 * M3 R2 暫存與 Threads Worker 前端客戶端(可注入 fetcher 測試完整請求形狀):
 * - uploadToStaging:上傳圖片/影片至 R2 暫存桶(回傳公開 HTTPS URL + deleteToken + 15 分鐘到期時間)
 * - deleteFromStaging:發完即刪(憑 X-Delete-Token 立即從 R2 移除;cleanup 語意盡力而為不拋錯)
 * - Threads 代理端點:status / disconnect / container create / container poll / publish
 */
import { buildWorkerHeaders, MEDIA_WORKER_BASE } from './config';

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type StagingErrorCode =
  | 'disabled'
  | 'unauthorized'
  | 'invalid_file'
  | 'too_large'
  | 'network'
  | 'api'
  | 'parse';

export class StagingError extends Error {
  readonly code: StagingErrorCode;
  readonly status?: number;
  constructor(code: StagingErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'StagingError';
    this.code = code;
    this.status = status;
  }
}

export interface StagedMedia {
  key: string;
  url: string;
  deleteToken: string;
  expiresAt: number;
  contentType: string;
  size: number;
  kind: 'image' | 'video';
}

export interface ThreadsStatusResponse {
  configured: boolean;
  connected: boolean;
  userId?: string;
  expiresAt?: number;
}

export type ThreadsMediaType = 'IMAGE' | 'VIDEO';

export interface ContainerStatusResult {
  status: string;
  errorMessage: string | null;
}

function resolveBase(baseUrl?: string): string {
  const b = (baseUrl ?? MEDIA_WORKER_BASE).trim().replace(/\/+$/, '');
  if (!b) throw new StagingError('disabled', '尚未設定 MEDIA_WORKER_BASE');
  return b;
}

async function parseJsonOrThrow(resp: Response, label: string): Promise<Record<string, unknown>> {
  const text = await resp.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!resp.ok) throw new StagingError('api', `${label} (${resp.status})`, resp.status);
      throw new StagingError('parse', `${label} 回應格式錯誤`, resp.status);
    }
  }
  if (!resp.ok) {
    const msg = typeof data.error === 'string' ? data.error : `${label} (${resp.status})`;
    if (resp.status === 401) throw new StagingError('unauthorized', msg, 401);
    if (resp.status === 413) throw new StagingError('too_large', msg, 413);
    if (resp.status === 415) throw new StagingError('invalid_file', msg, 415);
    throw new StagingError('api', msg, resp.status);
  }
  return data;
}

/** 推斷標準 MIME(部分瀏覽器對 .mov 或 .jpg 的 file.type 可能為空)。 */
export function resolveStagingContentType(file: { name: string; type: string }): string {
  const raw = file.type.split(';')[0]!.trim().toLowerCase();
  if (raw) return raw;
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'mov') return 'video/quicktime';
  return '';
}

/** 上傳媒體至 R2 短期暫存桶(15 分鐘 TTL + 發完即刪)。 */
export async function uploadToStaging(
  file: File,
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<StagedMedia> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  const contentType = resolveStagingContentType(file);
  if (!contentType) {
    throw new StagingError('invalid_file', '無法辨識檔案格式(僅支援 JPEG/PNG/MP4/MOV)');
  }

  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/staging/upload`, {
      method: 'POST',
      headers: buildWorkerHeaders({ 'Content-Type': contentType }),
      body: file,
    });
  } catch {
    throw new StagingError('network', '無法連線至暫存圖床 Worker');
  }
  const data = await parseJsonOrThrow(resp, 'staging upload');
  if (
    typeof data.key !== 'string' ||
    typeof data.url !== 'string' ||
    typeof data.deleteToken !== 'string'
  ) {
    throw new StagingError('parse', '暫存上傳回應缺少必要欄位');
  }
  return {
    key: data.key,
    url: data.url,
    deleteToken: data.deleteToken,
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 15 * 60 * 1000,
    contentType: typeof data.contentType === 'string' ? data.contentType : contentType,
    size: typeof data.size === 'number' ? data.size : file.size,
    kind: data.kind === 'video' ? 'video' : 'image',
  };
}

/** 發完即刪:憑 deleteToken 立即從 R2 移除暫存檔(用於 finally,盡力執行、絕不拋錯)。 */
export async function deleteFromStaging(
  key: string,
  deleteToken: string,
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<boolean> {
  if (!key || !deleteToken) return false;
  const base = (opts.baseUrl ?? MEDIA_WORKER_BASE).trim().replace(/\/+$/, '');
  if (!base) return false;
  const fetcher = opts.fetcher ?? fetch;
  try {
    const resp = await fetcher(`${base}/api/staging/${key}`, {
      method: 'DELETE',
      headers: buildWorkerHeaders({ 'X-Delete-Token': deleteToken }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function buildThreadsAuthUrl(installId: string, baseUrl?: string): string {
  const base = resolveBase(baseUrl);
  return `${base}/auth/threads/start?install=${encodeURIComponent(installId)}`;
}

export async function fetchThreadsStatus(
  installId: string,
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<ThreadsStatusResponse> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/threads/status?install=${encodeURIComponent(installId)}`, {
      method: 'GET',
      headers: buildWorkerHeaders(),
    });
  } catch {
    throw new StagingError('network', '無法連線至 Threads Worker');
  }
  const data = await parseJsonOrThrow(resp, 'threads status');
  return {
    configured: Boolean(data.configured),
    connected: Boolean(data.connected),
    userId: typeof data.userId === 'string' ? data.userId : undefined,
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : undefined,
  };
}

export async function disconnectThreads(
  installId: string,
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<void> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/threads/disconnect`, {
      method: 'POST',
      headers: buildWorkerHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ installId }),
    });
  } catch {
    throw new StagingError('network', '無法連線至 Threads Worker');
  }
  await parseJsonOrThrow(resp, 'threads disconnect');
}

export async function createThreadsContainer(
  input: {
    installId: string;
    mediaType: ThreadsMediaType;
    mediaUrl: string;
    text?: string;
  },
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<{ containerId: string }> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/threads/container`, {
      method: 'POST',
      headers: buildWorkerHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
  } catch {
    throw new StagingError('network', '無法連線至 Threads Worker');
  }
  const data = await parseJsonOrThrow(resp, 'threads container');
  if (typeof data.containerId !== 'string' || !data.containerId) {
    throw new StagingError('parse', 'Threads 建立容器回應缺少 containerId');
  }
  return { containerId: data.containerId };
}

export async function pollThreadsContainer(
  input: { installId: string; containerId: string },
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<ContainerStatusResult> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  const qs = new URLSearchParams({
    install: input.installId,
    containerId: input.containerId,
  });
  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/threads/container?${qs.toString()}`, {
      method: 'GET',
      headers: buildWorkerHeaders(),
    });
  } catch {
    throw new StagingError('network', '無法連線至 Threads Worker');
  }
  const data = await parseJsonOrThrow(resp, 'threads container status');
  return {
    status: typeof data.status === 'string' ? data.status : 'UNKNOWN',
    errorMessage: typeof data.errorMessage === 'string' ? data.errorMessage : null,
  };
}

export async function publishThreadsContainer(
  input: {
    installId: string;
    creationId: string;
    stagingKey?: string;
    deleteToken?: string;
  },
  opts: { baseUrl?: string; fetcher?: Fetcher } = {},
): Promise<{ postId: string; stagingDeleted: boolean }> {
  const base = resolveBase(opts.baseUrl);
  const fetcher = opts.fetcher ?? fetch;
  let resp: Response;
  try {
    resp = await fetcher(`${base}/api/threads/publish`, {
      method: 'POST',
      headers: buildWorkerHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
  } catch {
    throw new StagingError('network', '無法連線至 Threads Worker');
  }
  const data = await parseJsonOrThrow(resp, 'threads publish');
  if (typeof data.postId !== 'string' || !data.postId) {
    throw new StagingError('parse', 'Threads 發佈回應缺少 postId');
  }
  return {
    postId: data.postId,
    stagingDeleted: Boolean(data.stagingDeleted),
  };
}
