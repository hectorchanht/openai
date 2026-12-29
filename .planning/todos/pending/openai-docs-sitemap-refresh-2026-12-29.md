---
created: 2026-12-29
repo: hectorchanht/openai
severity: low
source: .planning/audits/drift-2026-12-29.md (F7)
---

# Refresh README, sitemap dates and smoke results; add CLAUDE.md

- `README.md` + `README.en.md`: two pages, not one; without secrets the live check goes red only if production differs from `main`.
- `site/sitemap.xml`: set real `lastmod` dates, and add a check or generate them.
- `.smoke/RESULTS.md`: re-run and update, or replace the snapshot with the command.
- Add a short CLAUDE.md per `~/.claude/claude-md-standard.md`: edit chrome only through `chrome/` + `tools/chrome.js`; compare icons by pixels; fetch before `live.check.js`; a `knownBug` needs a todo.

## Done when
- Both READMEs say the same and match the workflow; sitemap dates match the last page change.
