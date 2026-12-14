/**
 * Threads 媒體發佈連線與發佈狀態機(M3,經由 MEDIA-Message Cloudflare Worker + R2 短期暫存):
 * - 未設定 VITE_MEDIA_WORKER_BASE → disabled(優雅降級,不發任何網路請求)
 * - 支援圖片(JPEG/PNG ≤8MB)與影片(MP4/MOV ≤50MB)
 * - 發佈流程:上傳至 R2 暫存 → 建立 Threads 容器 → 輪詢就緒 → 發佈(Worker finally 刪 R2)
 *   + 前端 finally 雙重保底呼叫 deleteFromStaging(發完即刪)
 */
import { useCallback, useEffect, useState } from 'react';
import { waitForContainerReady } from '../services/instagram/graph';
import {
  buildThreadsAuthUrl,
  createThreadsContainer,
  deleteFromStaging,
  disconnectThreads,
  fetchThreadsStatus,
  pollThreadsContainer,
  publishThreadsContainer,
  resolveStagingContentType,
  uploadToStaging,
  type ThreadsMediaType,
} from '../services/staging/client';
import { MEDIA_WORKER_ENABLED } from '../services/staging/config';
import { getInstallId } from '../services/staging/installId';
import type { PublishStage } from './useFacebook';

export type ThreadsMediaStatus =
  | 'disabled'
  | 'checking'
  | 'unconfigured'
  | 'disconnected'
  | 'connected'
  | 'error';

export const THREADS_CAPTION_MAX = 500;
const THREADS_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const THREADS_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

export function validateThreadsMedia(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; mediaType: ThreadsMediaType } | { ok: false; reason: string } {
  const mime = resolveStagingContentType(file);
  if (mime === 'image/jpeg' || mime === 'image/png') {
    if (file.size <= 0) return { ok: false, reason: '圖片檔案為空' };
    if (file.size > THREADS_IMAGE_MAX_BYTES) return { ok: false, reason: 'Threads 圖片上限 8MB' };
    return { ok: true, mediaType: 'IMAGE' };
  }
  if (mime === 'video/mp4' || mime === 'video/quicktime') {
    if (file.size <= 0) return { ok: false, reason: '影片檔案為空' };
    if (file.size > THREADS_VIDEO_MAX_BYTES) return { ok: false, reason: '影片上限 50MB(R2 暫存限制)' };
    return { ok: true, mediaType: 'VIDEO' };
  }
  return { ok: false, reason: 'Threads 媒體僅支援 JPEG/PNG 圖片或 MP4/MOV 影片' };
}

export interface ThreadsPublishOutcome {
  kind: 'image' | 'video';
  postId: string;
}

export function useThreadsMedia() {
  const [status, setStatus] = useState<ThreadsMediaStatus>(
    MEDIA_WORKER_ENABLED ? 'checking' : 'disabled',
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [stage, setStage] = useState<PublishStage>(null);

  const refreshStatus = useCallback(async () => {
    if (!MEDIA_WORKER_ENABLED) {
      setStatus('disabled');
      return;
    }
    setStatus('checking');
    setErrorText(null);
    try {
      const res = await fetchThreadsStatus(getInstallId());
      if (!res.configured) {
        setStatus('unconfigured');
        setUserId(null);
      } else if (res.connected) {
        setStatus('connected');
        setUserId(res.userId ?? null);
      } else {
        setStatus('disconnected');
        setUserId(null);
      }
    } catch (err) {
      setStatus('error');
      setErrorText(err instanceof Error ? err.message : '無法確認 Threads 連線狀態');
    }
  }, []);

  useEffect(() => {
    if (!MEDIA_WORKER_ENABLED) return;
    // 檢查 OAuth callback 導回參數(#media?threads=connected 或 #media?threads=error&reason=...)
    const hash = window.location.hash;
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      const th = params.get('threads');
      if (th === 'error') {
        const reason = params.get('reason') ?? 'unknown';
        setErrorText(`Threads 授權失敗(${reason})`);
      }
      if (th) {
        // 清理 query 參數保持乾淨 hash
        window.history.replaceState(null, '', hash.slice(0, qIdx) || '#media');
      }
    }
    void refreshStatus();
  }, [refreshStatus]);

  const connect = useCallback(() => {
    if (!MEDIA_WORKER_ENABLED) return;
    const url = buildThreadsAuthUrl(getInstallId());
    window.location.href = url;
  }, []);

  const disconnect = useCallback(async () => {
    if (!MEDIA_WORKER_ENABLED) return;
    setErrorText(null);
    try {
      await disconnectThreads(getInstallId());
      setStatus('disconnected');
      setUserId(null);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '中斷 Threads 連線失敗');
    }
  }, []);

  const publish = useCallback(
    async (input: { file: File; caption: string }): Promise<ThreadsPublishOutcome> => {
      if (!MEDIA_WORKER_ENABLED || status !== 'connected') {
        const msg = '尚未連接 Threads 帳號';
        setErrorText(msg);
        throw new Error(msg);
      }
      const check = validateThreadsMedia(input.file);
      if (!check.ok) {
        setErrorText(check.reason);
        throw new Error(check.reason);
      }
      const trimmed = input.caption.trim();
      if (Array.from(trimmed).length > THREADS_CAPTION_MAX) {
        const msg = `Threads 說明上限 ${THREADS_CAPTION_MAX} 字`;
        setErrorText(msg);
        throw new Error(msg);
      }

      const installId = getInstallId();
      setPublishing(true);
      setErrorText(null);
      setStage('staging');

      let stagedKey: string | null = null;
      let stagedDeleteToken: string | null = null;
      let workerDeleted = false;

      try {
        const staged = await uploadToStaging(input.file);
        stagedKey = staged.key;
        stagedDeleteToken = staged.deleteToken;

        setStage('processing');
        const { containerId } = await createThreadsContainer({
          installId,
          mediaType: check.mediaType,
          mediaUrl: staged.url,
          text: trimmed || undefined,
        });

        await waitForContainerReady(() =>
          pollThreadsContainer({ installId, containerId }),
        );

        setStage('publishing');
        const result = await publishThreadsContainer({
          installId,
          creationId: containerId,
          stagingKey: staged.key,
          deleteToken: staged.deleteToken,
        });
        workerDeleted = result.stagingDeleted;

        return {
          kind: check.mediaType === 'VIDEO' ? 'video' : 'image',
          postId: result.postId,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Threads 發佈失敗';
        setErrorText(msg);
        throw err;
      } finally {
        if (stagedKey && stagedDeleteToken && !workerDeleted) {
          setStage('cleaning');
          await deleteFromStaging(stagedKey, stagedDeleteToken);
        }
        setStage(null);
        setPublishing(false);
      }
    },
    [status],
  );

  return {
    status,
    errorText,
    userId,
    publishing,
    stage,
    connect,
    disconnect,
    refreshStatus,
    publish,
  };
}
