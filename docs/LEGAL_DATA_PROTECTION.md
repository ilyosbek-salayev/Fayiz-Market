# Personal data — Uzbek law readiness (technical summary, not legal advice)

Checked 2026-12-10 against the amending law **OʻRQ-1125 of 26.03.2026** (in force 27.03.2026), official text
[lex.uz/uz/docs/-8099215](https://lex.uz/uz/docs/-8099215) (Russian, unofficial translation: [lex.uz/docs/8104580](https://lex.uz/docs/8104580)),
which gives Article 27¹ of the Law «On personal data» (OʻRQ-547) a new wording. Conclusions drawn from the old wording
(«all citizens' data must stay in Uzbekistan») no longer apply. Items marked **LAWYER** need a qualified Uzbek
lawyer's confirmation before public launch.

## What Article 27¹ now says

- **Must be stored in Uzbekistan:** (1) biometric data, (2) genetic data, (3) data of users of telecom operators
  working in Uzbekistan. Article 20 (new part one): only these databases are registered in the State register.
- **All other personal data** may be stored and processed abroad when **one** of these holds: the country is on the
  Cabinet of Ministers' list of states with adequate protection; or the operator follows standard contractual terms /
  binding corporate rules meeting requirements of the authorized body; or the operator complies with international
  standards on the authorized body's approved list. The law sets no transitional deadline.

## What Fayz Market processes

| Data | Where | Category under 27¹ |
|---|---|---|
| Customer name, phone, delivery address, order note, optional e-mail, Telegram ID, order and payment status | Cloudflare D1 `fayz-market` (region EEUR) | ordinary personal data → cross-border allowed under one condition |
| Delivery point coordinates (only when the customer picks one) | D1 | ordinary |
| Staff accounts (e-mail, name, phone, PBKDF2 hash), sessions (SHA-256 of token) | D1 | ordinary |
| Product/banner images | R2 `fayz-market-images` | not personal data |
| Push tokens, Web Push subscriptions | D1 | ordinary (device identifiers) |
| Anonymous analytics (random ids, no name/phone/IP) | D1 analytics tables | pseudonymous; minimal |
| Fingerprint/face unlock | **never leaves the phone**: the OS checks the finger, the app only unlocks a token in the Android keystore | no biometric data is processed by the operator — **LAWYER** to confirm |
| Card data | never received (Payme/Click pages) | — |

Fayz Market is not a telecom operator and stores no genetic data. **Therefore the mandatory in-country storage and the
State-register registration of Article 27¹/20 appear not to apply** — **LAWYER** to confirm.

## Condition for keeping data at Cloudflare (open)

| Option | Status |
|---|---|
| Country on the Cabinet's adequacy list | **LAWYER/owner:** check whether the list has been issued and which countries are on it (data is in the EU region; Cloudflare is a US company) |
| Standard contractual terms / binding corporate rules approved by the authorized body | **LAWYER:** whether Cloudflare's Data Processing Addendum (incl. standard contractual clauses) meets the authorized body's requirements once published |
| International standards on the approved list | **LAWYER:** Cloudflare holds ISO/IEC 27001, 27701, 27018 and SOC 2 — check against the authorized body's list |

If none can be satisfied, the fallback is moving D1 data to a hosting provider in Uzbekistan — a large change that is
**not** recommended before counsel says it is required.

## Other obligations kept in the product

Purpose limitation and minimisation (analytics without personal data), privacy policy `/privacy` with cross-border
statement, account deletion (in app + `/account-deletion`), opt-out of statistics, HTTPS everywhere, staff access by
role, audit log, no personal data in logs or reports. **LAWYER:** consent wording in the app, notification duties,
retention period for order/accounting records, operator registration duties outside Article 20.
