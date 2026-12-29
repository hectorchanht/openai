---
created: 2026-12-29
repo: hectorchanht/openai
severity: low
source: .planning/audits/drift-2026-12-29.md (F8)
---

# Run the browser check in CI and derive the page list

- `tests/browser.check.js:8`: take the Chrome path from an env var, then run it in CI against a local server before the deploy step.
- `tools/chrome.js:11` and `tests/seams.test.js:11`: derive the list from `site/**/*.html`, with an explicit exception for `404.html`.

## Done when
- A new page without chrome, canonical URL or sitemap entry fails the gate.
- The browser check runs on every push.
