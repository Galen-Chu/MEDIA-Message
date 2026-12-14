# MEDIA-Message(媒管庫)產品規劃

2026-09-23 產品討論定案、2026-09-29 repo 建立(M-PLAN v1)。與 [TEXT-Message(文管庫)](https://github.com/Galen-Chu/TEXT-Message) 為**家族產品**:文管庫文字為主,本產品**媒體為主、文字是說明**——編輯器的第一公民是媒體檔,caption 是附件欄,整個 IA 與文管庫鏡像對調。

## 1. 背景與定位

維護者於文管庫的發佈串接(Threads)與排程上見到效益後,規劃發佈**聲音/圖片/影像檔**至社群媒體。經評估採**獨立產品**而非併入文管庫,理由:

- 內容工作流定位為「媒體為主、文字是說明」——工作流主軸與文管庫(郵件→文字草稿→AI 改寫)相反,同專案會讓 IA 與資料模型兩頭拉扯;
- 分家的分水嶺明確:**需要自建圖床/媒體資產庫的那一刻**(見 §2 查證)——在此之前文管庫的媒體功能(YouTube 上傳)不遷移、不重複維運;
- 家族命名對仗:TEXT-Message(文管庫)↔ **MEDIA-Message(媒管庫)**;聲音線另議(見 §5 遠期)。

## 2. 平台能力查證(2026-09-23;動手前仍須依串接紀律複查當下文件)

| 平台 | 圖片 | 影片 | 純音檔 |
| --- | --- | --- | --- |
| FB 粉專 | **可直傳二進位**(`/{page-id}/photos` 的 `source` multipart) | 可直傳(resumable) | 不支援 |
| YouTube | — | 文管庫已上線(瀏覽器直傳 resumable,模組可複製) | 不支援 |
| Threads | **只吃公開 hosted URL**(container `image_url`,Meta 自行抓取;JPEG/PNG ≤8MB) | 只吃 hosted URL(`video_url`) | 不支援 |
| Instagram | 只吃 hosted URL(container 模式;另需商業帳號+綁粉專) | hosted URL | 不支援 |

來源:[Meta Graph API — Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)、[Meta — Instagram Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing)、[Threads API 媒體規格整理(PostProxy)](https://postproxy.dev)、[Ayrshare — Threads media hosting](https://www.ayrshare.com)。

**含義**:

1. FB 是唯一「本地檔案直接上傳」全程通的平台 → MVP 首發;**FB 粉專建立為共用前置**(文管庫的 FB 文字串接亦用它,2026-09-29 維護者確認兩邊都會做)。
2. Threads/IG 需公開網址。已知 workaround:先以 `published=false` 上傳至自家 FB 粉專拿 hosted URL,再餵 container——**URL 穩定性屬 M3 動手前必查證項**;若需自建圖床(Cloudflare R2 或 worker 服務檔案),即觸發新一期決策(新基礎設施+隱私邊界)。
3. 無主流社群平台接受純音檔 → 聲音內容的真實形態是 podcast hosting(Firstory/SoundOn 等,API 可用性待查)或「音+封面→影片」;故順位最後、屆時再議產品名(VOICE-Message / AUDIO-Message)。

## 3. 核心迴圈與紅線

**迴圈**:本地媒體檔 → 寫說明(caption)→ 選平台 → 立即發佈或排程 → 發佈歷史。

**紅線(整套沿用文管庫體系;2026-12-13 M3 修訂納入 R2 短期暫存邊界)**:

- **本機媒體檔僅存瀏覽器記憶體,絕不落地**;Facebook(M1)與 YouTube(M2)維持全程瀏覽器直傳、零後端;落地僅 metadata(檔名/類型/大小/平台/說明);
- **Instagram / Threads(M3)短期暫存特例(D9)**:因 Meta 容器 API 強制要求公開 HTTPS 網址,僅此兩平台允許透過自管 Cloudflare Worker + R2 桶(`tmp/`)提供暫存網址,且嚴守三重防線——**發佈結束或失敗於 `finally` 立即憑 `deleteToken` 刪除 + 讀取端 15 分鐘硬 TTL(逾時即刪並回 410) + 每小時 cron 清掃**;絕不作為永久圖床;
- **排程一律走平台原生**——「立即上傳 + 平台排定時間」(YouTube `publishAt`、FB `scheduled_publish_time`)。worker 佇列不得承載媒體;
- worker 職責僅限:R2 短期暫存媒體(發完即刪)、Threads 平台 OAuth 代管(token AES-GCM 加密保存於 KV、可隨時 revoke)、Threads 媒體容器 API 代呼叫;
- caption 的 AI 能力沿用 Gemini BYOK 模組,key 僅存使用者瀏覽器。

## 4. 決策記錄(D1–D9,2026-09-23 討論、2026-09-29 隨 repo 建立暫行定案;任一項動工前維護者可推翻,改動即更新本節)

- **D1 MVP 平台順序**:FB 粉專 → YouTube → Threads/IG(依 §2 工程現實排序,非偏好排序)
- **D2 YouTube 去向**:以**複製**(非遷移)帶入本 repo;文管庫現有 YouTube 上傳不動,兩邊穩定後再議文管庫側除役與否
- **D3 一期媒體來源**:本地檔案(僅記憶體+metadata 落地);圖床自建屬後期(與 M3 綁定,見 D9)
- **D4 排程模式**:平台原生排程為唯一路徑;worker 不碰排程佇列
- **D5 與 TEXT-Message 整合**:深連結雙向導(排程/說明預填);Meta OAuth app 可共用但 token 各自 worker 保管,避免部署互綁;發文歷史維持各自資料邊界
- **D6 技術骨架**:同 stack 同慣例——React+TypeScript(strict)+Vite、Cloudflare Workers+R2+KV、vitest(純邏輯必測、**完整請求形狀斷言**)、E2E smoke 等級、UI 字串集中 constants.ts;共用元件用**複製**、不 monorepo
- **D7 上傳路徑與 token 保管(2026-10-05 定案,採案 a)**:**瀏覽器端完成 FB OAuth**——FB JS SDK `FB.login({ config_id })` 直接回傳短效 user token(約 1–2 小時,**全程不需 app secret**),token 僅存記憶體;瀏覽器 GET `/me/accounts`(Graph 允許 CORS)取 page token → 直傳 `POST /{page-id}/photos`(FormData multipart)與 `/videos`;**worker 完全不上線、零後端 secrets**。排程=FB 原生 `scheduled_publish_time`(上傳當下帶參數,10 分鐘~75 天窗口),上傳即排程、不必保存 token。組態=**另建「User access token」型組態**(2026-10-08 真機驗收定案:文管庫舊組態為 System-user 權杖類型,瀏覽器隱式流程被拒),權限**四項**:pages_show_list/pages_read_engagement/pages_manage_posts/**business_management**(粉專連結商業組合後 `/me/accounts` 必備,缺則回空清單;三障實錄見 `docs/SETUP.md` §8;M3 啟用 IG 時同組態補勾 `instagram_basic`、`instagram_content_publish`);page id 與 ig id 一律從原始回應文字抽取(坑#7)。前端環境變數:`VITE_FB_APP_ID`、`VITE_FB_CONFIG_ID`(非機密,缺=降級建置不失敗);後台唯一動作=App 設定加入本產品網域。**Graph 版本固定 v26.0**(圖片走 photos `source` multipart ≤4MB;影片走 `POST /{page-id}/videos` `source` multipart 單請求)。
- **D8 媒體 AI 一期(2026-11-20 定案,維護者指示「開發4」正式開工)**:**看圖生成說明/標籤**,Gemini 多模態 BYOK。①範圍:一期只吃圖片附件——影片 inline 裝不進 20MB 請求上限,誠實標示不支援(`unsupported_kind`);原檔 >15MB 拒絕(`image_too_large`);②金鑰:本機鍵 `media-message:gemini-key` 或勾選唯讀文管庫金鑰(IA-D8;來源偏好 `media-message:gemini-source`);③UI 慣例沿文管庫:無金鑰顯示按鈕但點擊僅提示+開金鑰 Modal(D5);生成結果=可編輯 Modal+標籤 chips 勾選後附加結尾。二期「圖片 AI 編修」維持候選未定案。
- **D9 M3 短期暫存圖床與 Threads/IG 發佈(2026-12-13 定案)**:捨棄不穩定的 FB unpublished-photo 繞路,改導入**自管 Cloudflare Worker + R2 短期暫存桶(`media-message-staging`)**,並同步建立 `docs/BACKEND.md`。①安全與隱私:白名單 MIME(JPEG/PNG ≤8MB,MP4/MOV ≤50MB,禁 SVG/HTML)、隨機 key `tmp/<ms>-<uuid>.<ext>`、上傳回傳一次性 `deleteToken`(R2 metadata 僅存 SHA-256 雜湊)、發佈成功或失敗皆於 `finally` 立即刪除、讀取端逾 15 分鐘即刪並回 `410`、每小時 cron `sweepExpiredStaging` 清掃殘留檔;選用 `WORKER_API_KEY` 保護 `/api/*`。②Instagram:沿用既有 FB 商家登入,於 `/me/accounts` 一併查詢 `instagram_business_account{id,username}`(免第二套 OAuth),前端走 `/{ig-id}/media` → 輪詢 `status_code` → `/{ig-id}/media_publish`(圖片限 JPEG,影片以 Reels 發佈,僅立即發佈)。③Threads:Worker 代管 Threads OAuth(KV AES-GCM 加密)與兩階段媒體容器發佈(`/{user-id}/threads` → 輪詢 `status` → `/{user-id}/threads_publish`,並在 Worker `finally` 刪除 R2 暫存檔)。未設 `VITE_MEDIA_WORKER_BASE` 時降級建置不失敗。

## 5. 分期

- **M0(✅ 2026-10-05 完成)**:repo 與文件(M-PLAN/CLAUDE.md/README)+ scaffold(Vite + TS strict + vitest + Playwright E2E smoke + CI/Pages workflows;工具鏈與設計系統自文管庫複製,詳見 CLAUDE.md 架構節)
- **M1(✅ 2026-10-05 實作完成;2026-10-06 正式站啟用模式部署成功、bundle 注入驗證;2026-12-13 補齊 >4MB 大圖前端瀏覽器記憶體一鍵壓縮轉 JPEG,GIF 保留不破壞動畫;真機驗收:連線授權+圖片/影片立即發佈通過,排程/邊界待測)**:FB 粉專媒體發佈——圖片直傳(`source` multipart)、影片直傳(`source` multipart 單請求,2026-10-19 改版)、`scheduled_publish_time` 原生排程、發佈歷史(僅 metadata);編輯器「附件為主、說明為輔」IA 首版
- **M2(✅ 2026-12-13 實作完成,待設定 `YOUTUBE_CLIENT_ID` secret 後正式站驗收):YouTube**——依 D2 複製文管庫 `services/youtube` 模組並獨立封裝 GIS 載入器(`gis`/`uploadApi`/`video`/`errors`/`config` + `useYoutube`),接入編發器發佈面板平台切換、標題預設推導與 100 UTF-8 bytes 截斷、隱私狀態與原生 `publishAt` 排程(零後端)、XHR 上傳進度、發佈史平台篩選與家族排程摘要共用代碼 `yt`、`deploy.yml` 選用注入 `YOUTUBE_CLIENT_ID`(缺漏降級不失敗)。設定與驗收檢查表見 `docs/SETUP.md` §9
- **M3(✅ 2026-12-13 實作完成,待維護者部署 Cloudflare Worker/R2 與設定 secrets 後正式站驗收):Instagram + Threads 媒體發佈(D9)**——自管 Cloudflare Worker + R2 短期暫存圖床(`worker/src/`,發完即刪 + 15 分鐘硬 TTL + 每小時 cron 清掃,完整手冊 `docs/BACKEND.md`),前端新增 `services/staging/`、`services/instagram/`、`hooks/useThreadsMedia.ts`,並於 `facebook/graph.ts` `/me/accounts` 自動偵測綁定的 IG 商業帳號;`PublishPanel` 擴充為四平台切換(`Facebook 粉專`/`YouTube`/`Instagram`/`Threads`),`History`/`Dashboard`/`family/config.ts` 同步支援 `instagram` / `threads`;`deploy.yml` 選用注入 `MEDIA_WORKER_BASE` / `MEDIA_WORKER_API_KEY`(缺漏降級不失敗)。設定與驗收檢查表見 `docs/SETUP.md` §10
- **M4(✅ 2026-11-20 一期實作完成,待正式站驗收):媒體 AI——看圖生成說明/標籤(D8)**——Gemini 多模態 BYOK 瀏覽器直呼,`services/gemini/caption.ts`(模型降級迴圈與文管庫 rewrite.ts 同形狀)+`keyStore.ts`(IA-D8:本機金鑰或勾選唯讀文管庫 `text-message:gemini-key`)+`useMediaAi`+說明卡 `AiCaption`(金鑰 Modal/結果 Modal 可編輯+標籤 chips 人審);一期只吃圖片(`checkImageEligible`:影片誠實不支援、>15MB 拒絕——base64 膨脹後近 20MB inline 請求上限)。原 2026-10-06 候選條目已由本條取代;二期「圖片 AI 編修」(Gemini 生成式改圖)維持候選。
- **候選(2026-10-11 提案):IA 版面對齊文管庫+家族串接**——側欄+頁籤殼層、四頁籤(媒管 Dashboard/編發器 Media/發佈史 History/媒庫 Library,命名 2026-10-11 定案)、同源契約鍵分級串接(L0 互連→L1 說明交接→L2 排程總覽)、跨產品敏感資料僅 Gemini 金鑰可共用(IA-D8,2026-10-12 定案);完整提案見 `docs/IA-PLAN.md`。**U1 已於 2026-10-20 開發完成並上線**;**U2–U4 2026-10-22 上線並正式站驗收通過(家族串接一期收尾)**;U5 隨後續擴充
- **遠期:聲音線**——已獨立為 `Galen-Chu/VOICES-Message`(聲管庫,V1–V3 已上線,V3 支援純前端 Canvas 波形+封面語音轉影片後直交本庫發佈)

## 6. 與 TEXT-Message 的邊界備忘

- FB **文字**發佈留在文管庫(`threads/` 模組鏡像),本產品不做純文字發佈;兩邊各自保管 token、路線圖互不綁架(2026-09-29 維護者確認);
- 文管庫既有功能(YouTube 上傳、Threads 發佈)不因本產品改動;
- 本產品開工與文管庫進行中事項(文庫雲端備份方案 A 等)互不阻塞。

## 9. M1 開工注意事項(2026-10-05,跨 session 交接)

- **M0(2026-10-05 已完成 scaffold,本條留檔)**:repo 原本僅 M-PLAN/CLAUDE.md/README——已 scaffold(同文管庫 stack:Vite + TS strict + vitest + E2E smoke + CI),`M-PLAN.md` §4 D6 為骨架規格;
- **M1 動工前先定 D7(上傳路徑與 token 保管)**:紅線「媒體絕不過後端」(§3)×「FB page token 保管於 worker」(文管庫模式)有張力 → 兩案:
  - (a) **瀏覽器端完成 FB OAuth**(popup + `config_id` 組態),page token 僅存記憶體、瀏覽器直傳 Graph API——媒體零後端,與文管庫 YouTube 上傳(token 僅記憶體、瀏覽器直傳)哲學一致,**建議採此**;
  - (b) worker 出借短期 page token 供瀏覽器直傳——token 暴露面較大且多一層複雜度;
- **可複用資產(文管庫 repo `Galen-Chu/TEXT-Message`)**:`docs/BACKEND.md` §7/§8(FB OAuth 組態模式全記錄:App 層級權限 → 組態 → config_id;踩坑 #7/#8 必讀)、`worker/src/facebook/`(OAuth/publish 模組模式)、`src/components/PublishCard.tsx`(平台頁簽 UI 模式);
- 現實狀態:粉專已建立並完成文字發文驗收(OAuth 組態模式);Meta App/商業組合/組態 ID 見文管庫 `docs/BACKEND.md` §7.2——**M1 沿用同一 App 與粉專**,組態是否另建視 media scope 而定。
