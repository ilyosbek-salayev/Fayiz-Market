# Phase 13 preparation — Authentication, Payments & Security

Not started. Starts only after the owner accepts [PHASE_12_REPORT.md](PHASE_12_REPORT.md).

| Ready to reuse | Where |
|---|---|
| SMS and email codes, sign-in limits | `customers.ts`, `otp.ts`, `email.ts`, `abuse.ts` |
| Payme / Click protocol, local mock | `payments.ts`, `scripts/deploy-qa/provider-test-mode.mjs` |
| Money rules and the report | [MONEY_REPORT_RULES.md](MONEY_REPORT_RULES.md) |
| TOTP code, sealed secrets | `totp.ts`, `secrets.ts` |

Open items of this phase: SEC-005, SEC-006, SEC-013, COM-002, FIN-002 (before real online payments), FIN-003, P04-CARRY-5.

Owner decisions before any code: SMS provider contract and sender name; Payme / Click merchant agreements; who may recover the
owner's account and how; whether 2FA is required for managers. Keys are entered by the owner, never sent in a chat.
