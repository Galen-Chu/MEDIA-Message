# 事故與教訓紀錄

避免重蹈:新事故往下追加,每筆必含**現象/根因/修復/防再發**。動手改 CI/workflow 前先讀完本檔。

## 2026-10-06 首次部署瞬間失敗——secrets context 不可用於 step 的 if:

- **現象**:push `7bf5760` 後 run [37405906031](https://github.com/Galen-Chu/MEDIA-Message/actions/runs/37405906031) 秒敗——`created_at == run_started_at == updated_at`,jobs 與 check-runs 全空(零 jobs),匿名 API 看不到任何錯誤訊息。
- **根因**:`deploy.yml` 注入步驟寫了 `if: ${{ secrets.FB_APP_ID != '' && secrets.FB_CONFIG_ID != '' }}`。官方 [context availability 表](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability):`jobs.<job_id>.steps.if` 允許的 context 僅 `github, needs, strategy, matrix, job, runner, env, vars, steps, inputs`——**不含 `secrets`**。workflow 檔在設置階段即被拒,job 從未啟動。此寫法在網路範例常見,實際違規。
- **修復**:commit `0d1cc13` 改為文管庫 production-proven 模式——secret 進步驟 `env:`、條件判斷移入 shell:

  ```yaml
  - name: Write optional FB env
    env:
      FB_APP_ID: ${{ secrets.FB_APP_ID }}
      FB_CONFIG_ID: ${{ secrets.FB_CONFIG_ID }}
    run: |
      if [ -n "$FB_APP_ID" ] && [ -n "$FB_CONFIG_ID" ]; then
        printf 'VITE_FB_APP_ID=%s\nVITE_FB_CONFIG_ID=%s\n' "$FB_APP_ID" "$FB_CONFIG_ID" > .env.production
      fi
  ```

  缺任一 secret 不寫檔=示範模式建置,行為不變。修復後 run [37406564536](https://github.com/Galen-Chu/MEDIA-Message/actions/runs/37406564536) 全綠、正式站上線。
- **為何本地三關沒抓到**:YAML 語法本身合法(`js-yaml` 解析通過),單元/建置/E2E 都不碰 workflow 語意——只有 GitHub runtime 驗證會拒。此類錯誤本地無法攔截,靠紀律預防。
- **防再發**:
  1. workflow 檔比照元件採**複製 proven 模式**——注入段抄文管庫 `TEXT-Message/.github/workflows/deploy.yml`,不徒手變體;
  2. 診斷口訣:**「瞬間失敗 + 零 jobs」= workflow 檔層級錯誤**(context 可用性、`on:`/語法),不必往下游查;
  3. 部署後以 bundle 探測驗證注入(curl 正式站 JS、grep 值)——注入步驟顯示 success ≠ 有寫檔(缺 secret 時靜默跳過也是 success)。

## 2026-12-14 Worker 部署跑錯目錄——wrangler 自動偵測把前端部署成 Workers 靜態站

- **現象**:維護者依 `docs/BACKEND.md` §4.3 執行 `npx wrangler deploy`,輸出顯示成功、網址 `https://media-message.<子網域>.workers.dev`;但名稱是 `media-message`(非 `media-message-worker`)、過程跑了 `npm run build` 並上傳 3 個靜態檔。探測:`/health` 回 **200 + 前端 HTML**(非預期的 JSON)。本機工作區多出 5 處變更:`package.json`(加 `deploy` script、`preview` 改 `wrangler dev`、devDeps 加 `wrangler`/`@cloudflare/vite-plugin`)、`package-lock.json`、`vite.config.ts`(plugins 加 `cloudflare()`)、`.gitignore`、新檔 `wrangler.jsonc`。
- **根因**:在 **repo 根目錄**執行(應在 `worker/`),且 `worker/wrangler.toml` 尚未從範本建立。wrangler 4.x 找不到組態時進入**自動設定**:偵測到 Vite 專案 →「Detected Project Settings」→ 安裝套件、改專案檔、建置並以 Workers static assets 部署**前端**。§4.1 程式碼塊雖有 `cd MEDIA-Message/worker`,但 §4.3 的部署指令獨立成塊、未重申目錄,另開終端機時容易漏。
- **修復**:①本機 `git checkout` 還原 4 檔+刪 `wrangler.jsonc`/`.wrangler`+`npm ci`,重建產物 hash 與變更前一致(`vite.config.ts` 的 `cloudflare()` 若被提交,會改變 GitHub Pages 建置輸出——**這批變更絕不可提交**);②誤部署的 `media-message` Worker 為前端的第二份公開副本(不同源=讀不到家族契約鍵、未列入 Meta App 網域,功能不完整),**待維護者**以 `npx wrangler delete --name media-message` 刪除;③M3 Worker 本身**尚未部署**,依修訂後 §4 重做。
- **防再發**:
  1. BACKEND §4 開頭加警示:所有 wrangler 指令在 `worker/` 執行、`worker/wrangler.toml` 須先存在;§4.3 指令塊補 `cd`;
  2. 診斷口訣:**看到「Detected Project Settings」/「Proceed with setup?」=位置錯了,Ctrl+C**;
  3. 部署判讀:正確輸出含 `media-message-worker`、cron 觸發器、`STAGING`/`TOKENS` 綁定;**`/health` 要看內容是 JSON,200 不算數**(SPA fallback 對任何路徑都回 200)——與 2026-10-06「step success ≠ 有寫檔」同一類教訓:成功訊號要驗內容,不驗狀態。
