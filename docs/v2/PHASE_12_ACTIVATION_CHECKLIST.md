# Phase 12 activation checklist (owner decision — nothing is live)

| # | Decision | Now | Owner |
|---|---|---|---|
| 1 | Who answers customers, in which hours, what the customer is promised | owner + managers with the right; no promise shown | **open** — blocks `chat` |
| 2 | How long messages and notices are kept | kept | **open** — blocks `chat` |
| 3 | `/privacy`: messages to the shop, notices | page unchanged | **open** (lawyer) — blocks `chat` |
| 4 | Phone push for a message or an answer | internal notice only | **open** |
| 5 | The synonym list (`SYNONYMS` in `search.ts`) | 16 direct translations | **open** |
| 6 | Recommendations from sales data, «bought together» (CX-002) | not used | **open** |
| 7 | Answer templates, automatic assignment, photos in messages | not built | **open** |

| # | Prerequisite | Status |
|---|---|---|
| A | 0012–0014, then 0015 with a restore point | pending |
| B | Staging on real D1: search time and rows read on the real catalogue | NOT TESTED |
| C | Push, notices and keyboard on phones, Android shell, iPhone PWA | NOT TESTED (Phase 15) |
| D | `ready: true`, then the flag; `smart_search` and `notification_center` do not depend on `chat` | not done |

Rollback: flags off. The old search, bell and profile return at once; messages and notices stay stored. Never delete the history.
