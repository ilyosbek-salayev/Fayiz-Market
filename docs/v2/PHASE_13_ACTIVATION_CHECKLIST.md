# Phase 13 activation checklist (owner decision — nothing is live)

| # | Decision | Now | Owner |
|---|---|---|---|
| 1 | SMS provider, contract, sender name, approved text | Eskiz adapter, mock only | **open** — blocks `sms_otp` |
| 2 | SMS a day for the whole shop (500 in the code) | proposal | **open** |
| 3 | A second owner account you trust | one owner | **open** — do it first |
| 4 | Who may recover the owner with a code | switch off | **open** — blocks `owner_recovery` |
| 5 | Must managers use two-step sign-in; session length (7 days) | voluntary; unchanged | **open** |
| 6 | Payme and Click contracts and keys | none | **open** — blocks `online_payments` |
| 7 | Fiscal receipts, IKPU codes, VAT | not built | **open** (lawyer, accountant) — blocks `online_payments` |

| # | Prerequisite | Status |
|---|---|---|
| A | 0012–0015, then 0016 with a restore point | pending |
| B | Staging: SMS to one own number, Payme sandbox, CPU of sign-in, a flood from many addresses | NOT TESTED |
| C | New admin app on every staff phone before anyone switches 2FA on (old ones have no code field) | pending |
| D | Phones, authenticator apps, Electron | NOT TESTED (Phase 15) |
| E | `ready: true`, then one flag at a time: `admin_2fa`, `sms_otp`, `online_payments` | not done |

Rollback: [PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md#way-back), [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md).
