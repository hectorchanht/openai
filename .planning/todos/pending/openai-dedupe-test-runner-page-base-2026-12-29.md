---
created: 2026-12-29
repo: hectorchanht/openai
severity: low
source: .planning/audits/drift-2026-12-29.md (F9)
---

# Replace the copied test runner and shared page base

- `test()` / `knownBug()` are copied in `tests/engine.test.js`, `tests/coverage.test.js` and partly `tests/seams.test.js`. Reuse Node's built-in `node:test`. Its `todo` tests do not fail the run, so keep the rule from `openai-fix-ladder-known-bugs-2026-12-29`.
- `:root` tokens and base rules are in both pages: move them to `site/chrome.css`.
- The language switcher is in both `site/index.html` and `site/lesson.js`: share one script.

## Done when
- `sweep.js repo .` reports 0 clones (1 clone, 12 lines on 2026-12-29).
- One definition of the tokens and one of the language switcher.
