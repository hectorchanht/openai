# OpenAI / OpenLLM — Dawn Studio flagship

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
