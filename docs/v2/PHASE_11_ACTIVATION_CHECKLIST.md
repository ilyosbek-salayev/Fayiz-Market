# Phase 11 activation checklist (owner decision — nothing is live)

| # | Decision | Now | Owner |
|---|---|---|---|
| 1 | May anyone besides the owner see the money report | nobody | **open** |
| 2 | Purchase price method (FIFO or average), price of the opening stock — before any profit | no profit shown | **open** (accountant) |
| 3 | Will shop expenses be recorded | not recorded | **open** |
| 4 | INV-001: order refunded before hand-over (manual payment) | [0020](STOCK_CONTRACT.md), ledger and audit preserved locally | release pending |

| # | Prerequisite | Status |
|---|---|---|
| A | 0012–0014 applied first; this phase has no migration | pending |
| B | Staging run on real D1 | NOT TESTED |
| C | Download on phones, Android shell, iPhone PWA, Electron | NOT TESTED (Phase 15) |
| D | `ready: true` for `finance`, then the flag | not done |

Rollback: flag off. Nothing is stored, so nothing is lost.
