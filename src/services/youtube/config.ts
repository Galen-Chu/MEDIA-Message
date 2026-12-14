/**
 * 建置期環境設定(YouTube 上傳模組,M2,D2 複製自文管庫並獨立演進)——
 * 唯讀 env;未設定=降級建置(不出現連線區),建置不得失敗(與 FB 模組同規)。
 *
 * 官方 API 參考:
 * - Resumable upload: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 * - videos.insert: https://developers.google.com/youtube/v3/docs/videos/insert
 * - GIS Token Model: https://developers.google.com/identity/oauth2/web/guides/use-token-model
 */
export const YOUTUBE_CLIENT_ID: string = (import.meta.env.VITE_YOUTUBE_CLIENT_ID ?? '').trim();

/** 未設定 Client ID 時為 false:YouTube 分頁顯示誠實降級提示(示範模式建置不失敗)。 */
export const YOUTUBE_ENABLED: boolean = YOUTUBE_CLIENT_ID.length > 0;

/** 最小權限:僅上傳(不含讀取頻道資料的 readonly scope)。 */
export const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';

/** Resumable 上傳起始端點(回應 Location 標頭為上傳作業 URL)。 */
export const YOUTUBE_UPLOAD_URL =
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';

/** Google Identity Services script URL(未連線/示範模式絕不載入)。 */
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
