# MEDIA-Message 後端手冊(BACKEND — M3 Cloudflare Worker + R2 短期暫存圖床)

> 本檔於 **2026-12-13 M3(Instagram + Threads 媒體發佈)** 上線時建立(依慣例:後端首度導入時才建立 `docs/BACKEND.md`)。
> **重要架構原則**:Facebook 粉專(M1)與 YouTube(M2)仍維持**純瀏覽器直傳、零後端**;本 Worker 僅服務需要公開 HTTPS 媒體網址的 Instagram 與 Threads 流程。

---

## 1. 為什麼 M3 需要 Worker + Cloudflare R2?

經 2026-12-13 複查官方文件:
- **Instagram Content Publishing API**(`POST /{ig-user-id}/media`):只接受公開 HTTPS 的 `image_url`(限 JPEG ≤8MB)或 `video_url`(Reels MP4/MOV),**不支援**瀏覽器直傳二進位。
- **Threads Media API**(`POST /{threads-user-id}/threads`):同樣只接受公開 HTTPS 的 `image_url`(JPEG/PNG ≤8MB)或 `video_url`(MP4/MOV),且 OAuth token 交換需要 `THREADS_CLIENT_SECRET`(不可放前端)。

原本評估過的「FB `published=false` 未發佈圖片拿暫時 URL」方案不穩定且會污染粉專媒體庫,故於 M3 定案改採**自管 Cloudflare R2 短期暫存圖床(D9 紅線修訂)**。

---

## 2. 隱私與資安防線(「發完即刪」三重保險)

1. **上傳即簽發一次性刪除憑證(`deleteToken`)**:
   - 上傳至 `POST /api/staging/upload` 會寫入不可列舉的隨機 key `tmp/<epochMs>-<uuid>.<ext>`。
   - R2 `customMetadata` **只存 `SHA-256(deleteToken)` 雜湊**,不存明文 token。
   - 無論 Instagram 或 Threads 發佈**成功或失敗**,前端與 Worker 的 `finally` 區塊都會立刻憑 `X-Delete-Token` 刪除該 R2 物件。
2. **15 分鐘硬 TTL(讀取端攔截)**:
   - 公開抓檔端點 `GET|HEAD /m/<key>`(供 Meta 爬蟲讀取)一律檢查 key 內建時間戳;超過 15 分鐘立即刪除並回傳 `410 Gone`,絕不提供過期檔案。
   - 所有回應均附帶 `Cache-Control: no-store`、`X-Robots-Tag: noindex, nofollow`、`X-Content-Type-Options: nosniff`。
3. **每小時 Cron 備援清掃 + 建議 R2 Lifecycle Rule**:
   - `worker/wrangler.toml.example` 內建 `crons = ["0 */1 * * *"]`,每小時執行 `sweepExpiredStaging` 清光任何因使用者斷網或關閉分頁而殘留且逾時的 `tmp/` 物件。
   - 建議額外在 Cloudflare R2 後台對 `media-message-staging` 桶建立「1 天自動過期刪除」Object Lifecycle Rule 作為最後防線。
4. **檔案格式與大小白名單**:
   - 僅接受 `image/jpeg`、`image/png`(≤8MB)與 `video/mp4`、`video/quicktime`(≤50MB);嚴格拒收 `text/html`、`image/svg+xml` 等可執行腳本格式,避免暫存網域成為 XSS 載體。
5. **端點存取與加密**:
   - 可選設定 `WORKER_API_KEY`:設了之後所有 `/api/*` 端點皆須驗證 `Authorization: Bearer <key>`(常數時間比對)。
   - Threads 長效 token 於 KV `TOKENS` 內以 **AES-GCM(`TOKEN_ENCRYPTION_KEY`)** 加密保存,到期前 7 天自動刷新;OAuth `state` 附 HMAC-SHA256 簽章防 CSRF。

---

## 3. API 端點一覽(`worker/src/index.ts`)

| Method & Path | 驗證 | 用途 |
| --- | --- | --- |
| `GET /health` | 公開 | 回傳 `{ ok, r2Configured, threadsConfigured }` |
| `POST /api/staging/upload` | 選用 Bearer | 上傳圖片/影片至 R2,回 `201 { key, url, deleteToken, expiresAt, contentType, size, kind }` |
| `GET\|HEAD /m/<key>` | 公開(Meta 爬蟲) | 提供未過期暫存媒體;逾 15 分鐘自動刪除並回 `410` |
| `DELETE /api/staging/<key>` | 選用 Bearer + `X-Delete-Token` | 發完即刪;token 不符回 `403`,不存在回 `404` |
| `GET /auth/threads/start?install=<id>` | 公開(瀏覽器導向) | 簽發 HMAC state 並導向 Threads OAuth 授權頁 |
| `GET /auth/threads/callback` | HMAC state | 換取 60 天長效 token、AES-GCM 加密存 KV,導回前端 `#media?threads=connected` |
| `GET /api/threads/status?install=<id>` | 選用 Bearer | 查詢是否已設定 secrets 與是否已連線 |
| `POST /api/threads/disconnect` | 選用 Bearer | 刪除 KV 內該瀏覽器的加密 token |
| `POST /api/threads/container` | 選用 Bearer | 代呼 `POST graph.threads.net/v1.0/{userId}/threads` 建立 IMAGE/VIDEO 容器 |
| `GET /api/threads/container` | 選用 Bearer | 代呼 `GET graph.threads.net/v1.0/{containerId}?fields=status,error_message` |
| `POST /api/threads/publish` | 選用 Bearer | 代呼 `POST /{userId}/threads_publish`,並於 `finally` 必刪傳入的 `stagingKey` |

---

## 4. 部署步驟(維護者在家用電腦執行)

> `worker/wrangler.toml` 已列入 `.gitignore`,請從範本複製填寫,切勿將 KV/R2 實例 ID 或任何機密提交進 repo。

> ⚠️ **所有 `wrangler` 指令一律在 `worker/` 目錄執行,且 `worker/wrangler.toml` 必須已存在**(2026-12-14 事故,見 `docs/INCIDENTS.md`)。在 repo 根目錄執行 `wrangler deploy` 不會報錯——wrangler 4.x 找不到組態時會自動偵測 Vite 專案,把**前端**部署成名為 `media-message` 的靜態站,並改寫 `package.json`/`package-lock.json`/`vite.config.ts`/`.gitignore`、新增 `wrangler.jsonc`。**看到「Detected Project Settings」或「Proceed with setup?」提示=位置錯了,立刻 Ctrl+C**(選 no 也不夠,後續仍會繼續設定)。

### 4.1 建立 Cloudflare R2 Bucket 與 KV Namespace

```bash
cd MEDIA-Message/worker

# 1. 建立 R2 短期暫存桶(需於 Cloudflare Dashboard 先開通 R2 免費方案)
npx wrangler r2 bucket create media-message-staging

# 2. 建立 KV Namespace(存 Threads 加密 token;僅用 IG 時可先略過)
npx wrangler kv namespace create TOKENS

# 3. 複製組態範本並填入上方回傳的 KV id
cp wrangler.toml.example wrangler.toml
```

建議於 Cloudflare Dashboard → R2 → `media-message-staging` → Settings → **Object lifecycle rules** 新增一條規則:Prefix `tmp/`、Delete objects after **1 day**(作為 cron 以外的平台層保險)。

### 4.2 設定 Worker Secrets

```bash
# (選用但強烈建議) 保護 /api/* 端點的 API key(與前端 GitHub secret MEDIA_WORKER_API_KEY 相同)
npx wrangler secret put WORKER_API_KEY

# 若啟用 Threads 媒體發佈(三個都要設;可沿用 TEXT-Message 的 Threads App)
npx wrangler secret put THREADS_CLIENT_ID
npx wrangler secret put THREADS_CLIENT_SECRET
# 產生 64 字元 hex: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put TOKEN_ENCRYPTION_KEY
```

### 4.3 部署與探測驗證

```bash
cd MEDIA-Message/worker   # 必須在 worker/ 目錄(見 §4 開頭警示)
npx wrangler deploy
```

**判讀輸出是否部署對了**:正確時會顯示 `Uploaded media-message-worker`、觸發器含 `schedule: 0 */1 * * *`、綁定列出 `STAGING`(R2)與 `TOKENS`(KV);**若名稱是 `media-message`(沒有 `-worker`)、或出現 `[build] Running: npm run build` / `Uploaded N of N assets`=部署到的是前端,不是本 Worker**。

部署成功後記下 Worker 網址(例如 `https://media-message-worker.<你的子網域>.workers.dev`),執行探測確認:

```bash
curl -sS https://media-message-worker.<你的子網域>.workers.dev/health
# 預期回傳:{"ok":true,"r2Configured":true,"threadsConfigured":true}
```

`/health` 回傳 HTML(`<!doctype html>…`)而非 JSON=部署到前端靜態站(SPA fallback 對任何路徑都回 200),不是本 Worker——**狀態碼 200 不代表部署正確,要看內容是 JSON**。

### 4.4 接回前端與 Meta 後台

1. **Threads App Redirect Callback URL**(Meta Developers → Threads 用例 → 設定):新增 `https://<你的-worker-domain>/auth/threads/callback`。
2. **Instagram Business 權限**(Meta 商家專用 Facebook 登入組態):補勾 `instagram_basic` 與 `instagram_content_publish`(詳見 `docs/SETUP.md` §10)。
3. **GitHub Repository Secrets**(`MEDIA-Message` repo → Settings → Secrets and variables → Actions):
   - `MEDIA_WORKER_BASE` = `https://<你的-worker-domain>`
   - `MEDIA_WORKER_API_KEY` = 與步驟 4.2 相同的 Bearer key(有設才填)
4. 推 commit 或至 Actions 手動重跑 `Deploy to GitHub Pages`,完成正式站啟用。
