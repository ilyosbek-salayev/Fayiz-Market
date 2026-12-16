# Account security (V2.0 Phase 13)

Code: `otp.ts`, `customers.ts`, `security.ts`, `admin-auth.ts`; migration 0016. Flags `sms_otp`, `admin_2fa`, `owner_recovery`: off.

## One-time codes (customers)

| Rule | How |
|---|---|
| Number in one form | «90 123-45-67», «998901234567» → `+998901234567` |
| Five minutes, five attempts, one use | `otp_codes`; simultaneous use: one winner |
| A new code ends the earlier one | trigger, whichever Worker version issued it. Before: the earlier code worked again after the newer was used |
| Bound to number and purpose | a sign-in code cannot reset a password |
| Not readable from a copy of the database | HMAC with a key made from `INTEGRATIONS_MASTER_KEY`; rows removed after a day |
| Sending limits | 60 s between codes (also for simultaneous requests), 5 an hour per number, 20 an hour per address, 500 SMS a day for the shop |
| Nobody learns who is registered | sign-in and password reset answer the same for known and unknown numbers. **Exception, as before:** registering a taken number says so |
| Real SMS | outside local development only with the Eskiz account **and** `sms_otp` |

## Staff

| Rule | How |
|---|---|
| Nobody is forced | each person switches two-step sign-in on; it starts only after a code from their app was accepted |
| Sign-in | password → code; 5 minutes, 5 attempts, 10 wrong codes in 15 minutes across attempts; a code works once |
| Way back in | 10 recovery codes, shown once, stored as hashes, each works once; or another owner removes the second step. No master password |
| Sensitive actions | keys, staff accounts, switches, 2FA itself: password (and code) again after 10 minutes |
| Sessions | 7 days; own devices listed and closed one by one or all; a closed session loses its pushes at once |
| Audit | every step by name, never a code, key or token |
| Flag off | password only, as before; keys and recovery codes stay stored, so switching on again needs no new setup |

`owner_recovery`: a forgotten owner password is replaced with a recovery code; all sessions end and the second step is still asked.
It is a separate switch because who may recover the owner is **not decided**.

Older admin apps have no field for the code: for an account with two-step sign-in they show a message and cannot enter.

## Open items of the audit

| ID | State after Phase 13 | Proof |
|---|---|---|
| SEC-005 | built locally, policy open; the panel warns while there is one owner | `phase13-verify`, `phase13-ui` |
| SEC-006 | decision recorded: the token stays in `localStorage`; scripts only from our own origin (CSP), sessions can be closed. `connect-src https:` is still wide because of maps | `build/pwa/_headers` |
| SEC-013 | refused attempts no longer write to D1 for up to a minute **in one isolate**. This is not a global limit: a flood spread over many isolates still writes. CPU and a distributed attack: **NOT TESTED** | `phase13-verify` |

Password hashing is unchanged (PBKDF2, 100 000 rounds, the Workers maximum).
