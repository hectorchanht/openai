---
created: 2026-12-29
repo: hectorchanht/openai
severity: high
source: .planning/audits/drift-2026-12-29.md (F2)
---

# Fix the seven KNOWN-BUGs in the review ladder

All in `site/lesson.js`:
1. `grade([], {})` reports passed (`tests/engine.test.js:64`).
2. Practising a finished ladder restarts it (`tests/engine.test.js:67`).
3. Switching language after finishing restarts it (`tests/engine.test.js:165`). `renderResult` writes state on every render; saving should happen once, when the last answer is given.
4. Dates are UTC, so a Hong Kong learner's +1 day review can be due an hour later (`tests/coverage.test.js:206`). Use the local calendar date in `today()`.
5. A review date is promised when saving failed (`tests/coverage.test.js:465`).
6. Saved state with `due` but no `step` throws RangeError (`tests/coverage.test.js:471`).
7. Added by the 2026-12-29 coverage burn: with the page left open after a pass, switching language on or after the due day climbs a step with no question answered (`tests/coverage.test.js:540`). Same cause as 3.

## Done when
- Each `knownBug(...)` is now a `test(...)` and passes.
- A known bug that starts passing makes the suite fail until it is moved to `test()`.
