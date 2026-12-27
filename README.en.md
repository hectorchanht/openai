# OpenAI / OpenLLM — Dawn Studio flagship

**[繁體中文](README.md) | [English](README.en.md)**

The flagship app that teaches people / humanity to use AI — a must-learn for adults in 2026.
Founded by Hector, 2026-11-22. Founding brief: Dawn canon (openai-openllm-founding-2026-11-22).

- Live: https://openai.dawnstudio.app/ · https://openllm.dawnstudio.app/ (one product, two names, one page)
- `site/` — the landing page (static, zero trackers), deployed to Cloudflare Pages project `openai`.
- Status: Flagship — in founding, curriculum canon in build.
- Curriculum dimensions: scientific papers · product apps · philosophy · skill cards · structural-problems field guide; a perpetually updated living canon fed one-way from the Dawn DB.

## Deploy (deployed == in GitHub)
- Push to `main` → `.github/workflows/deploy.yml`: seam tests → `wrangler pages deploy site` (project `openai`) → `node tests/live.check.js` (every file under `site/` must byte-match both live hostnames, else red).
- Needs repo secrets `CLOUDFLARE_API_TOKEN` (Pages:Edit) + `CLOUDFLARE_ACCOUNT_ID`. Without them nothing deploys and the live check goes red.
- Local: `node tests/seams.test.js && node tests/engine.test.js && node tests/coverage.test.js`; real Chrome: `node tests/browser.check.js <baseURL>`.

## Shared chrome + icons (design-lint T2 / T3)
- Header/footer: edit `chrome/header.html` / `chrome/footer.html`, then `node tools/chrome.js` re-stamps every page; styles in `site/chrome.css`. Seam test fails on drift.
- App icons: `node tools/icons.js` rebuilds all PNG icons (regular 66% centred + maskable safe-zone) from `tools/icon-master-512.png`. Seam test fails on drift.
- Design lint: `node ~/agent-board/tools/design-lint/lint.js check . --no-t1`.
