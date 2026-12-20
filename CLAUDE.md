# CLAUDE.md

MEDIA-Message(媒管庫;repo Galen-Chu/MEDIA-Message)— 社群媒體**媒體發佈**工具:媒體為主、文字是說明。與 TEXT-Message(文管庫)為家族產品,技術骨架與慣例整套沿用文管庫(見下);**目前狀態:M0+M1 已上線——正式站啟用模式部署成功(2026-10-06,bundle 注入驗證);M1 真機驗收進行中(2026-10-08 連線授權+圖片發佈、2026-10-20 影片發佈先後通過,排程/邊界待測,實錄=`docs/SETUP.md` §8);U1 版面殼層(側欄四頁籤)2026-10-20 開發完成(三關全綠,隨下批 push 上線)**,產品決策 D1–D7 定案見 `docs/M-PLAN.md` §4。

## 常用指令

```bash
npm run dev        # 開發伺服器
npm run build      # 型別檢查 + vite build(+ worker 型別檢查)
npm test           # 單元測試(vitest)
npm run test:contrast    # WCAG AA 對比度稽核(scripts/contrast-audit.mjs)
npm run test:typography  # 字體規格稽核(scripts/typography-audit.mjs;2026-11-20 自文管庫推廣)
npm run test:e2e   # Playwright E2E(serve dist;跑之前先 npm run build)
```

## 架構(M1;後續期次擴充)

- 前端:React 19 + TypeScript 7(strict)+ Vite 8 + Vitest 5(2026-10-20 工具鏈對齊文管庫 proven 配方,零程式改動;`vite.config.ts` 的 `test.pool:'threads'` 是 Vitest 5 forks 在 Windows 隨機丟檔的修正,勿改回);編輯器第一公民=媒體檔(本地檔案僅記憶體,落地僅 metadata)
- `src/App.tsx` — U1 版面殼層:側欄四頁籤(媒管 Dashboard/編發器 Media/發佈史 History/媒庫 Library,`docs/IA-PLAN.md` IA-D2),activeTab 由 hash 初始化+聆聽 hashchange(切頁 `replaceState` 不塞返回歷史);編輯器狀態(file/previewUrl/caption/mode)留 App 層——切頁籤不遺失、上傳中切頁不中斷(IA-PLAN §3.3),狀態量小不加全域 store
- `src/services/facebook/` — M1 FB 粉專模組(**D7:瀏覽器端 OAuth、零後端、零 app secret**):`config`(env+Graph v26.0)/`sdk`(FB JS SDK 載入、`FB.login({config_id})` 回短效 user token)/`graph`(`/me/accounts` 錨定抽取 page id 與 `instagram_business_account{id,username}`、photos multipart 直傳、影片 videos `source` multipart 單請求;fetch 可注入)/`schedule`(排程時間窗純邏輯)/`errors`(Graph code 分類)
- `src/hooks/useFacebook.ts` — FB 連線狀態機(`disabled|disconnected|connecting|connected|error`;token 僅記憶體、過期導向重連);`publish`(FB 圖/影直傳)與 `publishInstagram`(M3:R2 短期暫存 → IG 容器三步 → `finally` 必刪暫存檔)
- `src/services/instagram/graph.ts` — **M3 Instagram Content Publishing API**:JPEG 單圖(≤8MB)/MP4+MOV Reels(≤50MB)驗證、`createIgContainer`/`getIgContainerStatus`/`publishIgContainer`、通用容器輪詢器 `waitForContainerReady`(IG 與 Threads 共用)
- `src/services/staging/` + `src/hooks/useThreadsMedia.ts` — **M3 短期暫存與 Threads 媒體發佈客戶端**:`config`(`VITE_MEDIA_WORKER_BASE`/`VITE_MEDIA_WORKER_API_KEY`,未設=降級不失敗)/`installId`/`client`(上傳 R2、憑 `X-Delete-Token` 發完即刪、Threads OAuth 與容器代理);hook 負責狀態同步、OAuth 導回清理與 `finally` 雙重保底刪除暫存檔
- `worker/src/` — **M3 Cloudflare Worker + R2 短期暫存圖床(`docs/BACKEND.md`,D9)**:`staging/r2.ts`(白名單 MIME 禁 SVG/HTML、隨機 key `tmp/<ms>-<uuid>.<ext>`、deleteToken SHA-256 雜湊驗刪、讀取端 15 分鐘硬 TTL 逾時回 410、每小時 cron `sweepExpiredStaging`)/`threads/{oauth,publish}.ts`(AES-GCM 加密 KV token、>2^53 ID 精確抽取)/`index.ts`(CORS、選用 `WORKER_API_KEY`、`GET/HEAD /m/<key>`、`/api/threads/publish` 於 `finally` 必刪暫存檔)
- `src/services/youtube/` + `src/hooks/useYoutube.ts` — **M2 YouTube 上傳模組(2026-12-13,D2 複製自文管庫並獨立 GIS 載入)**:`config`(`VITE_YOUTUBE_CLIENT_ID`,未設=降級不失敗)/`gis`(獨立 GIS script 惰性載入、僅 `youtube.upload` scope、中斷即 revoke)/`video`(UTF-8 bytes 截斷、標題推導、原生 `private + publishAt` 排程,純邏輯)/`uploadApi`(兩步 Resumable + XHR 進度,零後端)/`errors`;hook token 僅 `useRef` 記憶體、401 靜默續約重試一次
- `src/services/gemini/` — **M4 媒體 AI 一期(D8,2026-11-20)**:看圖生成說明/標籤,Gemini 多模態 BYOK 瀏覽器直呼——`caption.ts`/`keyStore.ts`(**IA-D8**:本機鍵 `media-message:gemini-key` 或勾選唯讀文管庫 `text-message:gemini-key`——永不寫入/清除對方鍵)
- `src/hooks/useMediaAi.ts` + `src/components/AiCaption.tsx` — busy/done/error 狀態機+說明卡 AI 操作列/金鑰 Modal/結果 Modal
- `src/services/history.ts` — 發佈歷史:僅 metadata 落地(localStorage `media-message:v1`,上限 200 筆,storage 可注入;支援 `facebook` / `youtube` / `instagram` / `threads`)
- `src/services/library.ts` — 媒庫說明素材:純文字範本(localStorage `media-message:library:v1`,上限 50 筆)
- `src/components/` — 殼層與四頁:`Sidebar`/`Dashboard`(統計卡+FB/IG/YT/Threads 連線摘要+近期排程)/`History`(四平台×發佈方式×媒體類型三維篩選 chips+記錄列表)/`Library`(說明素材+家族切換卡);編發器:`MediaPicker`(附件選檔+預覽+>4MB 非 GIF 圖片一鍵壓縮轉 JPEG)/`PublishPanel`(Facebook 粉專 / YouTube / Instagram / Threads 四平台切換+連線+階段進度+發佈)/`HistoryCard`
- `src/utils/` — `mediaKind.ts`、`imageCompress.ts`(>4MB 圖片瀏覽器記憶體漸進壓縮轉 JPEG)、`format.ts`、`dashboard.ts`、`historyFilters.ts`;`captionFile.ts` — 同名說明檔帶入(媒體+同名 `.txt` 一起選、說明欄空白才帶入;`.txt` 只在記憶體讀取,`docs/VIDEO-PIPELINE-PLAN.md` D9 交接約定)
- `src/index.css` — 設計系統自文管庫整套複製(深色模式、WCAG AA 已驗證 token;調整 palette 時重跑 `scripts/contrast-audit.mjs`)
- `vite.config.ts` 的 `base: '/MEDIA-Message/'` 為 Pages 子路徑所需,勿移除

## 平台串接設定與後端手冊

- 前端設定與驗收手冊:`docs/SETUP.md`——FB 後台來源(§2)、YouTube 設定與驗收(§9)、Instagram/Threads 設定與驗收(§10)、本機 `.env.local` 與正式 secrets
- 後端手冊:`docs/BACKEND.md`——M3 Cloudflare Worker + R2 短期暫存圖床(`media-message-staging`)+ KV `TOKENS` 部署與探測驗證
- 摘要:GitHub secrets `FB_APP_ID`/`FB_CONFIG_ID`(FB/IG)、`YOUTUBE_CLIENT_ID`(YouTube)、`MEDIA_WORKER_BASE`/`MEDIA_WORKER_API_KEY`(IG/Threads 暫存與發佈 Worker)→ `deploy.yml` 選用注入 `.env.production`(缺 secret=對應平台降級建置,不得失敗)

## CI/CD

- PR:`.github/workflows/ci.yml`(vitest → 對比度稽核 → 字體規格稽核 → build 含 worker 型別檢查 → Playwright)
- main push:`deploy.yml`(test → 對比度 → 字體 → build → E2E → Pages 部署;**E2E 是部署閘門**,示範與啟用兩種建置皆須通過——E2E 斷言採模式分歧擇一)
- secret 注入=選用式(`env:` + shell `if`,`secrets` context 不可用於 step `if:`);CI 事故與教訓見 `docs/INCIDENTS.md`

## 紅線(修改時勿破壞)

- **本機媒體檔絕不落地**——僅存瀏覽器記憶體,localStorage 只存 metadata 與使用者內容;FB(M1)與 YouTube(M2)維持全程瀏覽器直傳、零後端
- **M3 R2 短期暫存邊界(D9)**:僅 IG/Threads 流程允許暫存於自管 R2 `tmp/`,且**發佈成功或失敗必於 `finally` 刪除 + 讀取端 15 分鐘硬 TTL(逾時回 410 並自動清除)+ 每小時 cron 清掃**,絕不作為永久圖床;嚴格白名單 MIME(禁 SVG/HTML)
- token 僅記憶體者(瀏覽器直傳平台)中斷連線即 revoke;worker 代管者(Threads)AES-GCM 加密保存、可隨時 revoke
- 未設定對應 Client ID / 後端端點的建置=降級模式,**建置不得失敗**(文管庫同規)
- **跨產品(與文管庫/聲管庫同源 galen-chu.github.io)**:僅 Gemini 金鑰可共用——唯讀文管庫 `text-message:gemini-key`、永不寫入/清除對方鍵;OAuth token 與郵件內容**不流動**;其餘串接只走版本化 `family:*` 契約鍵、不互讀對方內部鍵(`docs/IA-PLAN.md` IA-D4/IA-D8)

## 慣例(沿用文管庫紀律)

- 語言:zh-Hant;UI 字串集中放 `constants.ts`,不散落元件
- **串接紀律**:動手寫任何平台 API 串接前,先查**當下**官方文件(端點、HTTP method、參數名、回應值型別逐一對照),文件 URL 註解在 config 常數旁;單元測試斷言**完整請求形狀**;Meta 系 id 可能超 JS 安全整數——從原始回應文字抽取
- 新增純邏輯一律配 vitest 單元測試;hooks 測試以 `// @vitest-environment jsdom` 單檔切環境;E2E 維持 smoke 等級
- 版本與依賴異動需同步 `package-lock.json`(部署用 `npm ci`)
- 與文管庫共用元件採**複製**,不 monorepo;兩產品路線圖互不綁架
- **CI/workflow 教訓見 `docs/INCIDENTS.md`**——改 workflow 前先讀;注入段一律複製文管庫 proven 模式(`env:`+shell `if`),`secrets` 不可用於 step 的 `if:`
- **文件慣例(2026-10-06 對齊文管庫)**:root 僅 `README.md`(對外門面+現況快照)與 `CLAUDE.md`(本檔),其餘全在 `docs/`、全大寫——計畫檔 `-PLAN` 後綴(`docs/M-PLAN.md` 為唯一常駐路線圖)、角色檔用職能名(`SETUP`/`INCIDENTS`/`BACKEND`);**開發時間軸 append 到 `docs/HISTORY.md`,CLAUDE.md 只留現況與待辦**

## 現況與待辦

> 📎 開發時間軸(2026-10-06 ~ 2026-12-13)在 `docs/HISTORY.md`。

**現況(2026-12-13)**:146 測(+26,含 Worker 14 測)/對比度 32 項/字體稽核/建置(含 `worker/tsconfig.json`)/Playwright E2E 8(示範與啟用雙模式)全綠。主線全數就緒=M0/M1(FB 粉專圖片+影片直傳、>4MB 大圖前端壓縮轉 JPEG)、**M2 YouTube 影片上傳整合(原生 `publishAt` 排程零後端)**、**M3 Instagram + Threads 媒體發佈與 Cloudflare R2 短期暫存圖床(發完即刪 + 15 分鐘 TTL + 每小時 cron 清掃,詳見 `docs/BACKEND.md`)**、M4 媒體 AI 一期(看圖生成說明/標籤,D8)、家族串接一期(U1–U4,支援三庫交接與排程摘要)。

- **M3 部署(2026-12-17 完成,探測驗證)**:Worker `media-message-worker` 上線(`/health` 三項皆 true、cron 每小時)、Worker secrets 四項、R2 lifecycle `tmp/` 1 天、repo secrets `MEDIA_WORKER_BASE`/`MEDIA_WORKER_API_KEY`+Pages 重跑(bundle 探測含 Worker 網址、Bearer 金鑰兩端一致)、Threads 回呼網址(維護者回報)。過程中根目錄誤部署一次,已歸檔 `docs/INCIDENTS.md`。
- 待辦排隊:repo secret `YOUTUBE_CLIENT_ID`、Meta 組態補勾 `instagram_basic` + `instagram_content_publish`,並依 `docs/SETUP.md` §5(第 3/5 項)/§9/§10 完成正式站驗收。
- **工作流程串接(2026-12-20)**:交接資料夾+媒管庫中樞(VIDEO-PIPELINE-PLAN §7、D8–D10);同名說明檔自動帶入已上線——有裝 video-pipeline skill 的機器須依該檔 §6 快照同步 ②/⑥。
- **媒體 AI**:一期「看圖生成說明/標籤」已於 2026-11-20 上線(D8);二期「圖片 AI 編修」(生成式)仍為候選,待維護者拍板,詳 M-PLAN §5。
