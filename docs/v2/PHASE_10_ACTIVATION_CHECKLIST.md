# Phase 10 activation checklist (owner decision — nothing is live)

| # | Decision | Local test value | Owner |
|---|---|---|---|
| 1 | Reservation time and which orders | 30 and 45 minutes | **open** (default: none) |
| 2 | Goods are taken at checkout, not at payment | as the shop works now | confirm |
| 3 | Payment against expiry: a started payment wins | built so | confirm |
| 4 | Minimal stock, shop-wide and per unit | 5 (existing warning) | **open** |
| 5 | Who writes off damaged goods, when | right `adjust` | **open** |
| 6 | When returned goods may be sold again | staff choose each time | **open** |
| 7 | Purchase price method: FIFO or weighted average | none chosen | **open** (accountant) |
| 8 | Which manager: see, receive, post, change, purchase price | none by default | **open** |
| 9 | Does one person write and post a receipt | right `post` is separate | **open** |
| 10 | First stock count and the date from which the journal counts | — | **open** |
| 11 | INV-001: cancel an order whose manual payment was refunded before hand-over | [0020 safeguards](STOCK_CONTRACT.md), local PASS | release pending |

| # | Prerequisite | Status |
|---|---|---|
| A | 0012 and 0013 applied first (0014 follows) | pending |
| B | 0014 in production: restore point, stock and order counts before and after, then «Tekshiruv» must be green | not applied |
| C | Staging run on real D1 | NOT TESTED |
| D | Cron Trigger for expiry, if decision 1 sets a time | not configured |
| E | Phones, scanners, APK file export | Phase 15 |
| F | `ready: true`, approved values, then the flag | not done |
