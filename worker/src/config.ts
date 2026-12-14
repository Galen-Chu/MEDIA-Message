/**
 * MEDIA-Message M3 Worker 常數與官方 API 端點(2026-12-13 逐項查證官方文件):
 * - R2 暫存紅線修訂:「發完即刪 + 15 分鐘硬 TTL + 每小時 cron 備援清掃」
 * - Threads API v1.0(圖片/影片容器兩階段發佈):
 *   https://developers.facebook.com/docs/threads/posts
 *   https://developers.facebook.com/docs/threads/threads-media
 */

/** R2 暫存物件硬上限:15 分鐘。客戶端發佈完必呼叫 DELETE;若斷線漏刪,超過即拒讀並清除。 */
export const STAGING_TTL_MS = 15 * 60 * 1000;

/** R2 暫存物件 key 前綴(便於 cron list 掃描與 R2 Lifecycle rule 防呆)。 */
export const STAGING_PREFIX = 'tmp/';

/** 圖片上限:8 MB(對齊 Meta Threads & Instagram 圖片抓取官方上限)。 */
export const STAGING_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** 影片上限:50 MB(兼顧 Cloudflare Worker 免費方案單請求記憶體與 IG/Threads 短片需求)。 */
export const STAGING_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** 允許暫存的 MIME 白名單與對應副檔名(不接受 HTML/SVG/JS,杜絕儲存在暫存域上的 XSS 風險)。 */
export const ALLOWED_MEDIA_MIME: Record<string, { ext: 'jpg' | 'png' | 'mp4' | 'mov'; kind: 'image' | 'video' }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
};

// ── Threads OAuth & Graph API v1.0 ──
export const THREADS_AUTHORIZE_URL = 'https://threads.net/oauth/authorize';
export const THREADS_TOKEN_URL = 'https://graph.threads.net/oauth/access_token';
export const THREADS_EXCHANGE_URL = 'https://graph.threads.net/access_token';
export const THREADS_REFRESH_URL = 'https://graph.threads.net/refresh_access_token';
export const THREADS_GRAPH_BASE = 'https://graph.threads.net/v1.0';

/** Threads 單篇貼文說明字數上限(官方限制 500 字)。 */
export const THREADS_TEXT_MAX = 500;

/** Threads 長效 token 提前刷新視窗:到期前 7 天。 */
export const TOKEN_REFRESH_LEAD_MS = 7 * 24 * 60 * 60 * 1000;

/** 瀏覽器 install ID 格式:8~64 字元英數與 _-。 */
export const INSTALL_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
