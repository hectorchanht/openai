---
created: 2026-12-29
repo: hectorchanht/openai
severity: medium
source: .planning/audits/drift-2026-12-29.md (F3)
---

# Get the 2026-12-21 gate tests onto GitHub main

`d9aaeb7` and `09f7cc6` (250 lines in `tests/coverage.test.js`) were never on `origin/main`. The audit branch `worktree-drift-audit-2026-12-29` merges them with the current `origin/main`; local `main` is fast-forwarded to it.

The audit did not push `main` because that triggers a production deploy. The push changes no file under `site/`.

## Done when
- `git log origin/main..main` is empty.
- The deploy run for that push is green, including the live check.
