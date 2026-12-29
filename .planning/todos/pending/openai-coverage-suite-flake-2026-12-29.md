---
created: 2026-12-29
repo: hectorchanht/openai
severity: medium
source: .planning/audits/drift-2026-12-29.md (F10)
---

# coverage.test.js failed once under load; find out why

One local run exited 1, four repeats and CI passed. The output was not kept, so the failing test is unknown. Suspect: `run()` (`tests/coverage.test.js:267`) hides a child-process timeout, because it returns only `status` and output.

These tests join the deploy gate once `main` is pushed, so a flake would block a deploy.

## Done when
- `run()` reports a timeout or spawn error by name (`r.error`, `r.signal`).
- The failure is reproduced under CPU load and fixed, or 20 runs under load pass.
