# MEDIA-Message(媒管庫)

社群媒體**媒體發佈**工具——媒體為主、文字是說明。選擇本地圖片/影音檔,撰寫說明後直傳平台發佈,排程一律使用平台原生機制。Facebook 與 YouTube 由瀏覽器直傳、不經後端;Instagram 與 Threads 因平台要求公開網址,經自管 R2 短期暫存、發完即刪。

TEXT-Message(文管庫)的家族產品:[文管庫](https://github.com/Galen-Chu/TEXT-Message)負責文字工作流(郵件→草稿→AI 改寫→發文),本產品負責媒體工作流。

**狀態:M0–M4(一期)皆已實作並部署至[正式站](https://galen-chu.github.io/MEDIA-Message/)**,各平台的正式站驗收進度不同(下表)。側欄四頁籤與文管庫家族串接已於 2026-10-22 驗收通過。產品規劃、平台能力查證與分期見 [`docs/M-PLAN.md`](docs/M-PLAN.md)。

## 平台支援

| 平台 | 圖片 | 影片 | 排程 | 正式站驗收 |
| --- | --- | --- | --- | --- |
| Facebook 粉專 | 直傳(≤4MB,超過可一鍵壓縮) | 直傳 | 原生 `scheduled_publish_time` | 圖片/影片立即發佈 ✅;排程/邊界待測 |
| YouTube | — | 直傳(可續傳上傳) | 原生 `publishAt` | 待設定 `YOUTUBE_CLIENT_ID` 後驗收 |
| Instagram | JPEG ≤8MB(經 R2 暫存) | Reels,MP4/MOV ≤50MB(經 R2 暫存) | —(僅立即發佈) | 待補 Meta 權限後驗收 |
| Threads | JPEG/PNG ≤8MB(經 R2 暫存) | MP4/MOV ≤50MB(經 R2 暫存) | —(僅立即發佈) | Worker 已部署(2026-12-17),待驗收 |

## 功能一覽

| 區塊 | 說明 |
| --- | --- |
| 版面殼層(U1) | 側欄四頁籤:🏠 媒管 Dashboard(發佈統計+近期排程+連線摘要)/🎬 編發器 Media(兩欄,窄螢幕自動單欄)/📅 發佈史 History(發佈方式×媒體類型篩選)/🗂️ 媒庫 Library(說明素材);`#media` 等 hash 深連結可直達頁籤;切換頁籤不遺失選好的檔案與說明 |
| 家族串接(U2–U4) | 與文管庫(TEXT-Message)同源零後端串接,並可接收聲管庫(VOICES-Message)送來的講稿:側欄常駐「文管庫 ↗」;媒庫收件匣接收文管庫「送至媒管庫」的文案(套用到編發器/存為素材/捨棄,側欄徽章、`#handoff` 深連結、即時更新);媒庫家族卡互看雙方近期排程。只交換文字與 metadata——媒體檔、token、郵件內容不流動 |
| 媒體附件 | 選擇本地圖片/影片檔(瀏覽器端僅存記憶體),即時預覽與規則提示;>4MB 圖片可一鍵壓縮轉 JPEG(GIF 除外);同時選取同名 `.txt` 會自動帶入空白的說明欄 |
| 說明與 AI | 附件的說明文字(本產品「文字是說明」);**看圖生成說明/標籤**(Gemini BYOK,僅圖片;可唯讀共用文管庫金鑰,結果可編輯後才帶入) |
| 發佈——Facebook 粉專 | **瀏覽器端 OAuth 連線**(零後端、零 app secret;token 僅記憶體)→ 選粉專 → 立即發佈或排程(平台原生 `scheduled_publish_time`);圖片/影片 multipart 直傳(XHR 上傳進度) |
| 發佈——YouTube | 瀏覽器端 Google OAuth(僅 `youtube.upload` 範圍)直傳影片,可設隱私與原生預約發佈。未通過 Google API 稽核的專案,上傳影片會鎖定為私人 |
| 發佈——Instagram / Threads | 經 `worker/`(Cloudflare Worker + R2)短期暫存供平台抓取,完成或失敗都立即刪除,另有 15 分鐘讀取期限與每小時清掃;Threads token 由 Worker 加密保管 |
| 發佈歷史 | 僅 metadata(檔名/類型/大小/說明/時間)存於各自瀏覽器 localStorage;排程記錄顯示「待發/應已發佈」 |
| 媒庫(說明素材) | 儲存常用說明/標籤組為純文字範本(本機 localStorage),一鍵套用到編發器;家族切換連結前往文管庫 |

各平台的環境變數皆為選用:未設定者只有該平台降級(例如缺 `VITE_FB_APP_ID` 就不出現 Facebook 連線按鈕),建置不會失敗。

## 開發

```bash
npm install
npm run dev      # 開發伺服器
npm run build    # 型別檢查(含 worker)+ 產出 dist/
npm test         # 單元測試(vitest)
npm run test:contrast    # WCAG AA 對比度稽核
npm run test:typography  # 字體規格稽核
npm run test:e2e # E2E smoke(Playwright,serve dist;需先 npm run build)
```

本機要連真實 Facebook:依 [`docs/SETUP.md`](docs/SETUP.md) §3,複製 `.env.example` 為 `.env.local` 填入兩個非機密 ID。YouTube 見 §9,Instagram/Threads 見 §10。

## 部署(GitHub Pages 自動部署)

push 到 `main` 即觸發 `.github/workflows/deploy.yml`:單元測試 → WCAG AA 對比度稽核 → 字體規格稽核 → 建置 → E2E smoke(部署閘門)→ 發佈到 GitHub Pages。PR 另有 CI 檢查(`.github/workflows/ci.yml`)。

平台設定由選用的 repo secrets 在建置時注入,缺少的平台自動降級:

| Secrets | 平台 | 設定教學 |
| --- | --- | --- |
| `FB_APP_ID`、`FB_CONFIG_ID` | Facebook、Instagram | [`docs/SETUP.md`](docs/SETUP.md) §4 |
| `YOUTUBE_CLIENT_ID` | YouTube | [`docs/SETUP.md`](docs/SETUP.md) §9 |
| `MEDIA_WORKER_BASE`、`MEDIA_WORKER_API_KEY` | Instagram、Threads | [`docs/SETUP.md`](docs/SETUP.md) §10 |

Worker 需另行手動部署,步驟見 [`docs/BACKEND.md`](docs/BACKEND.md)。CI 教訓與事故紀錄見 [`docs/INCIDENTS.md`](docs/INCIDENTS.md)。

> 隱私說明:Facebook 與 YouTube **不經後端**——媒體由瀏覽器直接送往平台,access token 僅存記憶體,關頁即消失。Instagram 與 Threads 的媒體會短暫存放於自管 R2,發佈結束即刪除;Threads token 加密保存於 Worker,可隨時中斷連線。使用 AI 說明時,圖片由瀏覽器直接送往 Google Gemini。發佈歷史僅 metadata 存於各自瀏覽器。詳見 [`docs/SETUP.md`](docs/SETUP.md) §7。

## 專案結構

```
src/
  components/          # Sidebar、Dashboard、History、Library、MediaPicker、PublishPanel、AiCaption、HistoryCard
  hooks/               # useFacebook、useYoutube、useThreadsMedia、useMediaAi
  services/facebook/   # 粉專 OAuth 與直傳(fetch 可注入)
  services/youtube/    # OAuth 與可續傳上傳
  services/instagram/  # 容器建立/輪詢/發佈
  services/staging/    # R2 暫存與 Threads 的 Worker 客戶端
  services/gemini/     # 看圖生成說明(BYOK)
  services/family/     # 家族交接與排程摘要
  services/history.ts  # 發佈歷史(僅 metadata)
  services/library.ts  # 媒庫說明素材(純文字範本)
  utils/ constants.ts  # 媒體類型、圖片壓縮、同名說明檔、統計與篩選;UI 字串集中
worker/                # Cloudflare Worker:R2 短期暫存、Threads OAuth 與發佈
e2e/                   # Playwright smoke
docs/                  # 見下方「文件導覽」
```

## 發展路線

| 期 | 內容 |
| --- | --- |
| M0 ✅ | 骨架與部署管線(2026-10-05) |
| M1 ✅ | Facebook 粉專圖片/影片發佈(2026-10-05 實作;排程/邊界待驗收) |
| U1–U4 ✅ | 側欄四頁籤與文管庫家族串接(2026-10-22) |
| M4 一期 ✅ | 媒體 AI:看圖生成說明/標籤(2026-11-20 實作;待正式站驗收) |
| M2 ✅ | YouTube 影片上傳(2026-12-13 實作;待正式站驗收) |
| M3 ✅ | Instagram/Threads 發佈與 R2 短期暫存(2026-12-13 實作、12-17 Worker 部署;待正式站驗收) |
| 候選 | M4 二期:圖片 AI 編修(待拍板) |

聲音線已獨立為 [聲管庫](https://github.com/Galen-Chu/VOICES-Message)。決策記錄 D1–D9 與各期細節見 [`docs/M-PLAN.md`](docs/M-PLAN.md)。

## 文件導覽

- [`docs/M-PLAN.md`](docs/M-PLAN.md) — 產品規劃:定位、平台能力查證、決策記錄 D1–D9、分期
- [`docs/IA-PLAN.md`](docs/IA-PLAN.md) — 版面對齊文管庫+家族串接規劃(U1–U5)
- [`docs/SETUP.md`](docs/SETUP.md) — 串接設定與驗收測試手冊(維護者/驗收測試者/自架者)
- [`docs/BACKEND.md`](docs/BACKEND.md) — Worker + R2 短期暫存的部署與驗證手冊
- [`docs/VIDEO-PIPELINE-PLAN.md`](docs/VIDEO-PIPELINE-PLAN.md) — 影片工作流程串接與交接約定
- [`docs/HISTORY.md`](docs/HISTORY.md) — 開發時間軸
- [`docs/INCIDENTS.md`](docs/INCIDENTS.md) — 事故與教訓紀錄(現象/根因/修復/防再發)
- [`CLAUDE.md`](CLAUDE.md) — 工程慣例:架構、紅線、CI/CD、開發待辦


## 授權

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
