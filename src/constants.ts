import type { MediaKind, PublishPlatform, TabKey } from './types';
import type { FacebookErrorCode } from './services/facebook/errors';
import type { FacebookStatus, PublishStage } from './hooks/useFacebook';
import type { MediaAiErrorCode } from './hooks/useMediaAi';
import type { ThreadsMediaStatus } from './hooks/useThreadsMedia';
import type { YoutubeErrorCode } from './services/youtube/errors';
import type { YoutubeStatus } from './hooks/useYoutube';
import type { PrivacyStatus } from './services/youtube/video';

// UI 字串集中於此,不散落元件(家族慣例)

export const APP_TITLE = 'MEDIA-Message';
export const APP_NAME = '媒管庫';
export const APP_TAGLINE = '媒體為主,文字是說明——選擇本地圖片/影音檔,撰寫說明後直傳平台發佈';

export const FOOTER_NOTE =
  'Facebook/YouTube 瀏覽器直傳;Instagram/Threads 經自管 R2 短期暫存圖床,發完即刪(硬上限 15 分鐘)。';
export const FOOTER_PLAN_URL = 'https://github.com/Galen-Chu/MEDIA-Message/blob/main/M-PLAN.md';
export const FOOTER_PLAN_TEXT = '平台支援與分期規劃(M-PLAN)';

// ── 編輯器(附件為主、說明為輔)──
export const MEDIA_HEADING = '媒體附件';
export const MEDIA_PICK = '選擇檔案';
export const MEDIA_REMOVE = '移除';
export const MEDIA_RULES = [
  '圖片:FB 單圖 ≤4MB(超過可一鍵壓縮轉 JPEG);IG 限 JPEG ≤8MB;Threads 支援 JPEG/PNG ≤8MB',
  '影片:建議 MP4/MOV;支援 Facebook、YouTube、Instagram Reels 與 Threads',
  '一次一則貼文、單一媒體檔,選新檔即取代',
  '可同時選同名 .txt 說明檔(如 clip01.mp4 + clip01.txt),說明欄空白時自動帶入',
  '本機僅存瀏覽器記憶體;IG/Threads 暫存於自管 R2 圖床,發完即刪(逾 15 分鐘自動清除)',
];
export const MEDIA_KIND_LABEL: Record<MediaKind, string> = {
  image: '圖片',
  video: '影片',
  audio: '聲音',
  other: '其他',
};
export const AUDIO_KIND_HINT = '目前無平台可發佈純音檔(M-PLAN §2 查證),僅供預覽';
export const MEDIA_OVERSIZED_HINT = '超過 Facebook 單圖 4MB 上限(僅在瀏覽器記憶體內轉為 JPEG 壓縮,不上傳任何伺服器)';
export const MEDIA_OVERSIZED_GIF_HINT = 'GIF 超過 Facebook 4MB 上限——動態圖檔不自動壓縮(避免失去動畫),請先縮減檔案大小';
export const MEDIA_COMPRESS_BTN = '🗜️ 壓縮至 4MB 內(JPEG)';
export const MEDIA_COMPRESSING = '壓縮中…';
export const MEDIA_COMPRESS_DONE = (before: string, after: string, dims: string) =>
  `已壓縮為 JPEG:${before} → ${after}(${dims})`;
export const MEDIA_COMPRESS_STILL_LARGE = '已嘗試最高壓縮仍超過 4MB——請先用外部工具縮小解析度後再選檔';
export const MEDIA_COMPRESS_FAILED = '瀏覽器無法壓縮這張圖片——請先轉成 4MB 以下 JPEG/PNG 後再選檔';

export const CAPTION_HEADING = '說明';
export const CAPTION_HINT = '附件為主、說明為輔——圖片說明或影片說明(選填)';
export const CAPTION_PLACEHOLDER = '這張照片/這支影片的說明…';

// ── 同名說明檔帶入(VIDEO-PIPELINE-PLAN §7 交接約定;說明檔只在記憶體讀取)──
export const CAPTION_FILE_APPLIED = (name: string) => `已帶入說明檔 ${name}`;
export const CAPTION_FILE_SKIPPED_NONEMPTY = (name: string) =>
  `說明欄已有內容,未帶入 ${name}(要改用說明檔請先清空說明欄再重選)`;
export const CAPTION_FILE_UNMATCHED = '說明檔需與媒體檔同名(如 clip01.mp4 + clip01.txt),未帶入';
export const CAPTION_FILE_NO_MEDIA = '只選到說明檔——請同時選擇媒體檔與同名 .txt';
export const CAPTION_FILE_ERROR: Record<'too_large' | 'empty' | 'read_failed', (name: string) => string> = {
  too_large: (name) => `說明檔 ${name} 超過 64KB,未帶入`,
  empty: (name) => `說明檔 ${name} 是空的,未帶入`,
  read_failed: (name) => `說明檔 ${name} 讀取失敗,未帶入`,
};

// ── AI 看圖生說明(M-PLAN D8 一期,BYOK;金鑰=本機或唯讀文管庫 IA-D8)──
export const AI_GENERATE_BTN = '✨ AI 生成說明';
export const AI_GENERATING = '生成中…';
export const AI_STOP_BTN = '⏹ 停止';
export const AI_KEY_BTN = '🔑 AI 金鑰';
export const AI_KEY_SOURCE_OWN = '金鑰:本機';
export const AI_KEY_SOURCE_PEER = '金鑰:文管庫(唯讀)';
export const AI_KEY_SOURCE_NONE = '金鑰:未設定';
export const AI_NEED_IMAGE = '請先選擇圖片附件,再使用 AI 生成說明';
export const AI_NO_KEY = '尚未設定 AI 金鑰——可自行填入,或勾選使用文管庫已設定的金鑰';

export const AI_KEY_MODAL_TITLE = '🔑 AI 金鑰設定';
export const AI_KEY_OWN_LABEL = '本機金鑰(只存在此瀏覽器)';
export const AI_KEY_OWN_PLACEHOLDER = '貼上 Gemini API key(AIza… 或 AQ. 開頭)';
export const AI_KEY_SAVE = '儲存本機金鑰';
export const AI_KEY_SAVED_NOTICE = '已儲存本機金鑰';
export const AI_KEY_CLEAR = '清除';
export const AI_KEY_CLEARED_NOTICE = '已清除本機金鑰';
export const AI_KEY_PEER_CHECK = '使用文管庫已設定的金鑰(唯讀)';
export const AI_KEY_PEER_DETECTED = '已偵測到文管庫的金鑰';
export const AI_KEY_PEER_MISSING = '未偵測到文管庫的金鑰——先在文管庫設定';
export const AI_KEY_NOTES = [
  '金鑰只存在此瀏覽器(localStorage),不經任何後端。',
  '勾選「文管庫金鑰」=唯讀文管庫設定的金鑰;文管庫端清除後,這裡即讀不到。',
  '兩個產品花同一份 Gemini 配額。',
  'AI 生成時,圖片會直送 Google Gemini API;本站不留存圖片與生成結果。',
];
export const AI_KEY_CLOSE = '關閉';

export const AI_RESULT_TITLE = '✨ AI 生成結果';
export const AI_RESULT_TAGS_LABEL = '建議標籤(點擊加入/移出)';
export const AI_RESULT_APPLY = '帶入說明';
export const AI_RESULT_APPLIED_NOTICE = '已帶入說明(勾選的標籤附加於結尾)';
export const AI_RESULT_COPY = '複製';
export const AI_RESULT_COPIED_NOTICE = '已複製到剪貼簿';
export const AI_RESULT_COPY_FAILED = '複製失敗(瀏覽器未允許存取剪貼簿)';
export const AI_RESULT_CLOSE = '關閉';

export const AI_ERROR_COPY: Record<MediaAiErrorCode, string> = {
  invalid_key: '金鑰無效或沒有權限——請檢查 AI 金鑰設定',
  quota: 'Gemini 配額已用盡或被限流——稍後再試',
  server: 'Google 服務暫時異常,請稍後再試',
  network: '網路異常,請確認連線後再試',
  no_content: '模型沒有回覆內容,請再試一次',
  model_unavailable: '目前沒有可用的模型候選,請稍後再試',
  aborted: '已停止',
  unknown: '發生未知錯誤,請再試一次',
  no_key: AI_NO_KEY,
  peer_key_missing: '文管庫的金鑰已不存在(可能已在文管庫清除)——改用本機金鑰,或回文管庫重新設定',
  unsupported_kind: 'AI 生成說明一期只支援圖片附件(影片不支援)',
  image_too_large: '圖片超過 15MB,超出 inline 請求上限——請改用較小的圖',
};

// ── 發佈面板 ──
export const PUBLISH_PLATFORM_LABEL = '發佈平台';
export const PUBLISH_PLATFORM_LABELS: Record<PublishPlatform, string> = {
  facebook: 'Facebook 粉專',
  youtube: 'YouTube',
  instagram: 'Instagram',
  threads: 'Threads',
};
export const PLATFORM_SHORT_LABEL: Record<PublishPlatform, string> = {
  facebook: 'Facebook',
  youtube: 'YouTube',
  instagram: 'Instagram',
  threads: 'Threads',
};
export const PUBLISH_HEADING = '發佈——Facebook 粉專';
export const PUBLISH_YT_HEADING = '發佈——YouTube';
export const PUBLISH_IG_HEADING = '發佈——Instagram';
export const PUBLISH_TH_HEADING = '發佈——Threads';
export const PUBLISH_CONNECT = '連接 Facebook';
export const PUBLISH_YT_CONNECT = '連接 YouTube';
export const PUBLISH_TH_CONNECT = '連接 Threads';
export const PUBLISH_DISCONNECT = '中斷連線';
export const PUBLISH_PAGE_LABEL = '發佈粉專';
export const PUBLISH_MODE_LABEL = '發佈方式';
export const PUBLISH_MODE_NOW = '立即發佈';
export const PUBLISH_MODE_SCHEDULE = '排程(平台原生 scheduled_publish_time)';
export const PUBLISH_SCHEDULE_LABEL = '排程時間(至少 10 分鐘後;圖片 75 天內、影片 6 個月內)';
export const PUBLISH_BUTTON_NOW = '立即發佈';
export const PUBLISH_BUTTON_SCHEDULE = '排程發佈';
export const PUBLISH_UPLOADING = '上傳中…';
export const PUBLISH_DEMO_NOTE =
  '尚未設定 Facebook 連線參數(VITE_FB_APP_ID / VITE_FB_CONFIG_ID)——示範模式建置,發佈功能未啟用;設定後此處出現連線區';
export const PUBLISH_YT_DEMO_NOTE =
  '尚未設定 YouTube 連線參數(VITE_YOUTUBE_CLIENT_ID)——示範模式建置,上傳功能未啟用;設定後此處出現連線區';
export const PUBLISH_IG_DEMO_NOTE =
  '尚未設定 Instagram 所需參數(VITE_FB_APP_ID / VITE_FB_CONFIG_ID 與暫存圖床 VITE_MEDIA_WORKER_BASE)——示範模式建置,請先完成 docs/BACKEND.md 部署';
export const PUBLISH_TH_DEMO_NOTE =
  '尚未設定 Threads 暫存與發佈 Worker(VITE_MEDIA_WORKER_BASE)——示範模式建置,請先完成 docs/BACKEND.md 部署';
export const PUBLISH_TH_UNCONFIGURED_NOTE =
  'Worker 已連線,但尚未設定 Threads OAuth secrets(THREADS_CLIENT_ID / THREADS_CLIENT_SECRET / TOKEN_ENCRYPTION_KEY 與 KV TOKENS)';
export const PUBLISH_STAGING_PRIVACY_NOTE =
  '短期暫存圖床(R2):Meta API 需公開 HTTPS 網址供伺服器抓檔;發佈結束或失敗都會立即刪除暫存檔,並設 15 分鐘硬 TTL 與每小時自動清掃。';
export const PUBLISH_IG_IMMEDIATE_NOTE =
  'Instagram API 僅支援立即發佈(單張 JPEG 圖片 ≤8MB,或 MP4/MOV 影片以 Reels 發佈,說明上限 2,200 字)。';
export const PUBLISH_IG_NO_ACCOUNT_NOTE =
  '所選粉專尚未偵測到綁定的 Instagram 商業/創作者帳號——請確認粉專已連結 IG 專業帳號,並在 Meta 商家登入組態加入 instagram_basic 與 instagram_content_publish 權限後重新連線。';
export const PUBLISH_IG_BUTTON_NOW = '立即發佈至 Instagram';
export const PUBLISH_TH_IMMEDIATE_NOTE =
  'Threads 媒體發佈僅支援立即發佈(JPEG/PNG 圖片 ≤8MB,或 MP4/MOV 影片 ≤50MB;說明上限 500 字)。';
export const PUBLISH_TH_BUTTON_NOW = '立即發佈至 Threads';

export const PUBLISH_STAGE_LABEL: Record<Exclude<PublishStage, null>, string> = {
  staging: '1/4 上傳至 R2 短期暫存圖床…',
  processing: '2/4 等待平台抓取並轉碼媒體…',
  publishing: '3/4 正式發佈中…',
  cleaning: '4/4 立即清理 R2 暫存檔…',
};

export const PUBLISH_YT_VIDEO_ONLY = 'YouTube 僅支援上傳影片附件——請在左側選擇影片檔(.mp4/.mov/.webm)';
export const PUBLISH_YT_TITLE_LABEL = '影片標題(限 100 UTF-8 位元組,中文字約 33 字)';
export const PUBLISH_YT_TITLE_PLACEHOLDER = '留空則使用說明首行或檔名';
export const PUBLISH_YT_PRIVACY_LABEL = '隱私狀態';
export const PUBLISH_YT_PRIVACY_LABELS: Record<PrivacyStatus, string> = {
  private: '私人(僅自己可見)',
  unlisted: '不公開(知道連結者可見)',
  public: '公開',
};
export const PUBLISH_YT_MODE_NOW = '立即上傳';
export const PUBLISH_YT_MODE_SCHEDULE = '排程(YouTube 原生 publishAt,到點自動公開)';
export const PUBLISH_YT_SCHEDULE_LABEL = '預約公開時間(須為未來時間;上傳時以 private + publishAt 排程,零後端)';
export const PUBLISH_YT_AUDIT_NOTE =
  '未通過 Google API 稽核的專案,上傳影片一律鎖定為私人(可至 YouTube Studio 手動調整);token 僅存瀏覽器記憶體,中斷連線即撤銷。';
export const PUBLISH_YT_BUTTON_NOW = '立即上傳至 YouTube';
export const PUBLISH_YT_BUTTON_SCHEDULE = '排程上傳至 YouTube';

export const FB_STATUS_LABEL: Record<FacebookStatus, string> = {
  disabled: '未啟用',
  disconnected: '未連線',
  connecting: '連線中…',
  connected: '已連線',
  error: '連線錯誤',
};

export const YT_STATUS_LABEL: Record<YoutubeStatus, string> = {
  disabled: '未啟用',
  disconnected: '未連線',
  connecting: '連線中…',
  connected: '已連線',
  error: '連線錯誤',
};

export const TH_STATUS_LABEL: Record<ThreadsMediaStatus, string> = {
  disabled: '未啟用',
  checking: '確認狀態中…',
  unconfigured: '後端未設金鑰',
  disconnected: '未連線',
  connected: '已連線',
  error: '連線錯誤',
};

export const FB_ERROR_COPY: Record<FacebookErrorCode, string> = {
  disabled: 'Facebook 功能未啟用',
  sdk_load_failed: 'Facebook SDK 載入失敗,請檢查網路後重試',
  cancelled: '已取消連線',
  network: '網路錯誤,請重試',
  expired: '連線已過期或失效,請重新連線',
  permission: '權限不足——請確認後台組態已勾 pages_manage_posts 等三項權限',
  no_page: '找不到可發佈的粉專——請確認此帳號對粉專有建立內容權限',
  invalid_file: '檔案不符限制:圖片限 JPEG/PNG/GIF/BMP/TIFF 且 ≤4MB',
  schedule_window: '排程時間須在 10 分鐘後~75 天內(影片 6 個月內)',
  api: '平台回傳錯誤,請稍後重試',
  parse: '平台回應無法解析,請稍後重試',
  unknown: '發生未預期錯誤,請重試',
};

export const YT_ERROR_COPY: Record<YoutubeErrorCode, string> = {
  disabled: 'YouTube 功能未啟用',
  gis_load_failed: 'Google 登入元件載入失敗,請檢查網路後重試',
  popup_blocked: '瀏覽器封鎖了 Google 授權視窗,請允許彈出視窗後重試',
  access_denied: '未授予 YouTube 上傳權限',
  cancelled: '已取消連線',
  network: '網路錯誤,請重試',
  unauthorized: 'YouTube 授權已失效,請重新連線',
  quota: 'YouTube API 每日配額已達上限,請明天再試',
  forbidden: '權限不足或 Google Cloud 專案尚未啟用 YouTube Data API v3',
  invalid_request: '請求參數有誤(請檢查排程時間須為未來時間與檔案格式)',
  server: 'YouTube 服務暫時異常,請稍後重試',
  parse: 'YouTube 回應無法解析,請稍後重試',
  unknown: '發生未預期錯誤,請重試',
};

export const NOTICE_PUBLISHED = '已發佈!';
export const NOTICE_SCHEDULED = '已排程,平台將於指定時間自動發佈';
export const NOTICE_YT_UPLOADED = (videoId: string) => `已上傳至 YouTube(影片 id ${videoId})`;
export const NOTICE_YT_SCHEDULED = (when: string, videoId: string) =>
  `已排程於 YouTube(${when},影片 id ${videoId})`;
export const NOTICE_IG_PUBLISHED = (mediaId: string) =>
  `已發佈至 Instagram(貼文 id ${mediaId};暫存檔已刪除)`;
export const NOTICE_TH_PUBLISHED = (postId: string) =>
  `已發佈至 Threads(貼文 id ${postId};暫存檔已刪除)`;
/** 發佈成功但歷史寫入失敗(瀏覽器儲存空間已滿)時附在成功提示後。 */
export const NOTICE_HISTORY_NOT_SAVED =
  '——貼文本身已成功發佈;但瀏覽器儲存空間已滿,這筆紀錄未能保存,重新整理後不會出現在發佈歷史';

// ── 發佈歷史(僅 metadata 落地)──
export const HISTORY_HEADING = '發佈歷史';
export const HISTORY_HINT = '僅記錄檔名/類型/大小/說明等 metadata(本機 localStorage)';
export const HISTORY_EMPTY = '尚無發佈記錄';
export const HISTORY_CLEAR = '清除歷史';
export const HISTORY_CLEAR_CONFIRM = '確定清除所有發佈歷史?(僅清除本機 metadata 記錄,已發佈內容不受影響)';
export const HISTORY_STATUS_SCHEDULED = '排程中';
export const HISTORY_STATUS_PUBLISHED = '已發佈';

// ── 版面殼層(U1:側欄四頁籤,docs/IA-PLAN.md IA-D1/D2)──
export const SIDEBAR_IDENTITY_SUB = '社群媒體媒體發佈工具';
export const TAB_LABELS: Record<TabKey, string> = {
  dashboard: '媒管 Dashboard',
  media: '編發器 Media',
  history: '發佈史 History',
  library: '媒庫 Library',
};

// ── 媒管 Dashboard(統計由發佈歷史 metadata 即時計算)──
export const DASH_STATS_HEADING = '發佈統計';
export const DASH_STAT_PUBLISHED_MONTH = '本月已發佈';
export const DASH_STAT_PENDING = '待發排程';
export const DASH_STAT_IMAGES = '圖片數';
export const DASH_STAT_VIDEOS = '影片數';
export const DASH_CONNECT_HEADING = '連線狀態';
export const DASH_FB_CONNECTED = 'Facebook 已連線';
export const DASH_FB_NOT_CONNECTED = 'Facebook 未連線——到編發器連線後即可發佈';
export const DASH_YT_CONNECTED = 'YouTube 已連線';
export const DASH_YT_NOT_CONNECTED = 'YouTube 未連線';
export const DASH_TH_CONNECTED = 'Threads 已連線';
export const DASH_TH_NOT_CONNECTED = 'Threads 未連線';
export const DASH_START_BUTTON = '開始發佈';
export const DASH_UPCOMING_HEADING = '近期排程';
export const DASH_UPCOMING_EMPTY = '沒有待發的排程';

// ── 發佈史頁(篩選與排程狀態)──
export const HISTORY_FILTER_PLATFORM_LABEL = '平台';
export const HISTORY_FILTER_MODE_LABEL = '發佈方式';
export const HISTORY_FILTER_KIND_LABEL = '媒體類型';
export const HISTORY_FILTER_ALL = '全部';
export const HISTORY_FILTER_NOW = '立即';
export const HISTORY_FILTER_SCHEDULE = '排程';
export const HISTORY_FILTER_IMAGE = '圖片';
export const HISTORY_FILTER_VIDEO = '影片';
export const HISTORY_FILTER_EMPTY = '沒有符合篩選條件的記錄';
/** 排程記錄依排定時間與現在比較的狀態標籤。 */
export const HISTORY_STATE_PENDING = '待發';
export const HISTORY_STATE_DUE = '應已發佈';

// ── 媒庫頁(U1 首版=說明素材+家族切換卡,docs/IA-PLAN.md IA-D6)──
export const LIB_TEMPLATE_HEADING = '說明素材';
export const LIB_TEMPLATE_HINT =
  '儲存常用說明與標籤組(標籤組=只放標籤的範本),一鍵套用到編發器說明。純本機 localStorage;媒體檔絕不落地,媒庫只存文字素材。';
export const LIB_TEMPLATE_SAVE = '儲存目前說明';
export const LIB_TEMPLATE_SAVE_EMPTY_TITLE = '編發器的說明是空的——先到編發器撰寫,再回來儲存';
export const LIB_TEMPLATE_APPLY = '套用到編發器';
export const LIB_TEMPLATE_DELETE = '刪除';
export const LIB_TEMPLATE_DELETE_CONFIRM = '刪除這筆說明素材?';
export const LIB_TEMPLATE_EMPTY = '還沒有儲存的說明素材——在編發器寫好說明後,回這裡按「儲存目前說明」';
export const LIB_TEMPLATE_SAVED_NOTICE = '已儲存至說明素材';
/** 儲存時配額滿的誠實提示尾句(與發佈歷史同款)。 */
export const LIB_TEMPLATE_SAVE_FAILED = '——但瀏覽器儲存空間已滿,這筆素材未能保存';
export const LIB_TEMPLATE_APPLIED_NOTICE = '已套用到編發器說明,並切換至編發器';
export const LIB_FAMILY_HEADING = '家族';
export const LIB_FAMILY_HINT =
  '文管庫(TEXT-Message)負責文字工作流(郵件→草稿→發文),媒管庫負責媒體工作流。文管庫的文案可以「送至媒管庫」當說明——兩邊只交換文字,媒體檔、平台 token、郵件內容不流動。';
export const LIB_FAMILY_LINK = '前往文管庫 ↗';
/** 家族產品(文管庫)網址:側欄常駐切換與媒庫家族卡共用。 */
export const FAMILY_PEER_URL = 'https://galen-chu.github.io/TEXT-Message/';
/** U2 側欄常駐切換(IA-D7 ①;文管庫側欄對應「媒管庫 ↗」,兩邊文案格式一致)。 */
export const SIDEBAR_FAMILY_LINK = '文管庫 ↗';
export const SIDEBAR_FAMILY_TITLE = '前往文管庫(文字發文:郵件→草稿→發佈)';
/** 側欄第二條家族切換(2026-11-20 三方互連):聲管庫 V1 已上線,導覽連結不等 handoff;與聲管庫尚無 family:* 契約,純導覽。 */
export const FAMILY_VOICES_URL = 'https://galen-chu.github.io/VOICES-Message/';
export const SIDEBAR_VOICES_LINK = '聲管庫 ↗';
export const SIDEBAR_VOICES_TITLE = '前往聲管庫(錄音與講稿)';
export const LIB_FUTURE_NOTE =
  '媒體 metadata 區屬後續期次(docs/IA-PLAN.md U5)。';

// ── 媒庫收件匣(U3:文管庫「送至媒管庫」的文案;契約 family:handoff:v1,IA-PLAN §3.2)──
export const INBOX_HEADING = '來自文管庫';
export const INBOX_HINT = '文管庫按「送至媒管庫」的文案會出現在這裡;取用(套用/存為素材/捨棄)後即從收件匣移除,超過 7 天未取用自動失效。';
export const INBOX_EMPTY = '收件匣目前沒有來自文管庫的文案——在文管庫按「送至媒管庫」就會出現在這裡(超過 7 天未取用自動失效)。';
export const INBOX_APPLY = '套用到編發器';
export const INBOX_SAVE = '存為說明素材';
export const INBOX_DISMISS = '捨棄';
export const INBOX_DISMISS_CONFIRM = '捨棄這筆來自文管庫的文案?(文管庫端的原稿不受影響)';
export const INBOX_SENT_AT = (when: string) => `文管庫送出於 ${when}`;
export const INBOX_SENT_AT_FROM = (from: string, when: string) =>
  from === 'voices-message' ? `聲管庫送出於 ${when}` : INBOX_SENT_AT(when);
export const INBOX_APPLIED_NOTICE = '已把文管庫的文案帶入編發器說明';
export const INBOX_SAVED_NOTICE = '已存為說明素材';
export const INBOX_DISMISSED_NOTICE = '已捨棄';
/** 取用後寫回佇列失敗(配額滿)的誠實提示尾句:該筆重新整理後會再出現。 */
export const INBOX_REMOVE_FAILED = '——但瀏覽器儲存空間已滿,未能從收件匣移除,重新整理後會再出現';
// ── 家族排程摘要(U4:讀文管庫 family:schedule-feed:text-message:v1;陳舊 7 天即隱藏)──
export const PEER_FEED_HEADING = '文管庫近期排程';
export const PEER_FEED_AS_OF = (when: string) => `資料截至 ${when}`;
export const PEER_FEED_EMPTY = '文管庫目前沒有待發的排程';
/** 對方從未發佈摘要、或摘要超過 7 天陳舊時顯示(整區不顯示排程內容)。 */
export const PEER_FEED_UNAVAILABLE = '還沒收到文管庫的排程摘要(開啟過文管庫後就會出現)';
/** 側欄媒庫頁籤的待取用數徽章(螢幕閱讀器用的完整說法)。 */
export const INBOX_BADGE_LABEL = (n: number) => `收件匣有 ${n} 筆來自文管庫的文案`;
