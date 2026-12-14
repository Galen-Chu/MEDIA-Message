/**
 * YouTube 連線與上傳狀態機(M2,鏡像文管庫 useYoutube + 本庫 useFacebook):
 * - token 只存 useRef(不進 React render state、不進 localStorage)
 * - 中斷連線即呼叫 revokeYoutubeToken
 * - 401 時靜默續約並重試一次
 * - 影片位元組直傳 Google,不經任何後端
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { YOUTUBE_ENABLED } from '../services/youtube/config';
import { YoutubeError, toYoutubeError } from '../services/youtube/errors';
import { acquireYoutubeToken, loadGisScript, revokeYoutubeToken } from '../services/youtube/gis';
import { uploadVideo } from '../services/youtube/uploadApi';
import { buildVideoMetadata, type PrivacyStatus } from '../services/youtube/video';

export type YoutubeStatus = 'disabled' | 'disconnected' | 'connecting' | 'connected' | 'error';

export interface YoutubeUploadInput {
  file: File;
  title: string;
  description: string;
  privacyStatus: PrivacyStatus;
  publishAt?: string;
}

export interface UseYoutubeResult {
  status: YoutubeStatus;
  error: YoutubeError | null;
  connecting: boolean;
  uploading: boolean;
  /** 0–1(僅上傳期間有值,其餘 null)。 */
  progress: number | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  /** 上傳影片;回傳 YouTube video id。 */
  upload: (opts: YoutubeUploadInput) => Promise<string>;
}

interface TokenState {
  accessToken: string;
  expiresAt: number;
}

export function useYoutube(): UseYoutubeResult {
  const [status, setStatus] = useState<YoutubeStatus>(
    YOUTUBE_ENABLED ? 'disconnected' : 'disabled',
  );
  const [error, setError] = useState<YoutubeError | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  const tokenRef = useRef<TokenState | null>(null);

  useEffect(() => {
    if (!YOUTUBE_ENABLED) return;
    // 預熱 GIS script,讓點擊連線保持在瀏覽器使用者手勢有效期內(防彈窗封鎖)
    loadGisScript().catch(() => {
      /* 載入失敗在使用者實際連接時才回報 */
    });
  }, []);

  const ensureToken = useCallback(async (prompt: '' | 'select_account'): Promise<string> => {
    const t = tokenRef.current;
    if (t && Date.now() < t.expiresAt) return t.accessToken;
    const resp = await acquireYoutubeToken(prompt);
    tokenRef.current = {
      accessToken: resp.access_token,
      expiresAt: Date.now() + Math.max(resp.expires_in - 60, 60) * 1000,
    };
    return resp.access_token;
  }, []);

  const connect = useCallback(async () => {
    if (!YOUTUBE_ENABLED) return;
    setConnecting(true);
    setError(null);
    setStatus('connecting');
    try {
      await loadGisScript();
      await ensureToken('select_account');
      setStatus('connected');
    } catch (err) {
      const yerr = toYoutubeError(err);
      if (yerr.code === 'cancelled') {
        setStatus(tokenRef.current ? 'connected' : 'disconnected');
        return;
      }
      setError(yerr);
      setStatus('error');
      tokenRef.current = null;
    } finally {
      setConnecting(false);
    }
  }, [ensureToken]);

  const disconnect = useCallback(() => {
    const t = tokenRef.current;
    if (t) revokeYoutubeToken(t.accessToken);
    tokenRef.current = null;
    setError(null);
    setUploading(false);
    setProgress(null);
    setStatus(YOUTUBE_ENABLED ? 'disconnected' : 'disabled');
  }, []);

  const upload = useCallback(
    async (opts: YoutubeUploadInput): Promise<string> => {
      if (!YOUTUBE_ENABLED || status !== 'connected') {
        const yerr = new YoutubeError('unauthorized', '尚未連線或連線已失效');
        setError(yerr);
        throw yerr;
      }
      const metadata = buildVideoMetadata(opts);
      setUploading(true);
      setProgress(0);
      setError(null);
      try {
        let token = await ensureToken('');
        let result;
        try {
          result = await uploadVideo({
            token,
            file: opts.file,
            metadata,
            onProgress: (f) => setProgress(f),
          });
        } catch (err) {
          if (!(err instanceof YoutubeError) || err.code !== 'unauthorized') throw err;
          // token 失效:靜默續約後重試一次
          tokenRef.current = null;
          token = await ensureToken('');
          result = await uploadVideo({
            token,
            file: opts.file,
            metadata,
            onProgress: (f) => setProgress(f),
          });
        }
        return result.id;
      } catch (err) {
        const yerr = toYoutubeError(err);
        setError(yerr);
        if (yerr.code === 'unauthorized' || yerr.code === 'access_denied') {
          tokenRef.current = null;
          setStatus('error');
        }
        throw yerr;
      } finally {
        setUploading(false);
        setProgress(null);
      }
    },
    [ensureToken, status],
  );

  return { status, error, connecting, uploading, progress, connect, disconnect, upload };
}
