---
created: 2026-12-29
repo: hectorchanht/openai
severity: medium
source: .planning/audits/drift-2026-12-29.md (F5)
---

# Landing: Source A / Source B cards never sit side by side

`site/index.html:60-63` styles `.goal`, but the markup (`:125`) uses `class="dual"`. Rename the `.goal` rules to `.dual`, and remove the unused `--panel2` and `--good`. Load `impeccable` before the edit.

## Done when
- Two columns above 640px, one below; no sideways scroll at 320px.
- `browser.check.js` checks the column count at a wide viewport.
