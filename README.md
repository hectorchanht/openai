# OpenAI / OpenLLM — Dawn Studio flagship

**[繁體中文](README.md) | [English](README.en.md)**

教導人們／全人類使用 AI 的旗艦 app，是 2026 年成年人的必修課。
由 Hector 於 2026-11-22 創立。創立 brief：Dawn canon（openai-openllm-founding-2026-11-22）。

- 線上版本：https://openai.dawnstudio.app/ · https://openllm.dawnstudio.app/ （一個產品、兩個名稱、同一頁面）
- `site/`：landing page（static，零 trackers），deploy 至 Cloudflare Pages project `openai`。
- 狀態：旗艦項目，創立中，課程 canon 正在編製。
- 課程範疇：科學論文 · 產品 apps · 哲學 · 技能卡 · 結構性問題實地指南；持續更新的 living canon，由 Dawn DB 單向供稿。

## Deploy（已 deploy == 在 GitHub 內）
- Push 至 `main` → `.github/workflows/deploy.yml`：seam tests → `wrangler pages deploy site`（project `openai`）→ `node tests/live.check.js`（`site/` 下每個檔案須與兩個線上 hostnames 逐 byte 相符，否則為紅）。
- 需要 repo secrets `CLOUDFLARE_API_TOKEN`（Pages:Edit）+ `CLOUDFLARE_ACCOUNT_ID`。缺少則不會 deploy 任何內容，live check 亦會變紅。
- 本機：`node tests/seams.test.js && node tests/engine.test.js && node tests/coverage.test.js`；真實 Chrome：`node tests/browser.check.js <baseURL>`。

## 共用 chrome + icons（design-lint T2 / T3）
- Header／footer：修改 `chrome/header.html` / `chrome/footer.html`，再以 `node tools/chrome.js` 重新寫入每一頁；樣式在 `site/chrome.css`。若有 drift，seam test 會失敗。
- App icons：`node tools/icons.js` 由 `tools/icon-master-512.png` 重建所有 PNG icons（regular 為 66% 置中 + maskable safe-zone）。若有 drift，seam test 會失敗。
- Design lint：`node ~/agent-board/tools/design-lint/lint.js check . --no-t1`。
