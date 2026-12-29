---
created: 2026-12-29
repo: hectorchanht/openai
severity: high
source: .planning/audits/drift-2026-12-29.md (F1)
---

# Unknown paths must answer 404, not the home page

Merge `origin/dawn-404` (`152f004`, adds only `site/404.html`) into `main`. It was parked for missing deploy credentials, which now work.

First re-run the stub maker in dawn-studio (`lib/dawn-404/v1/stub.js openai`) in case the stub changed. The shared page sends a `not_found` beacon, so check the README "zero trackers" claim and reword it if needed.

## Done when
- `/definitely-not-here-xyz` returns 404 on both hostnames; `/` and `/hook/` return 200.
- `live.check.js` (or another automated check) fails if an unknown path returns 200.
- The dawn-studio `fleet.json` pending entry for openai is removed.
