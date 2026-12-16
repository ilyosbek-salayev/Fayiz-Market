# Marketing consent (V2.0 Phase 09)

**Status: technical part ready, policy BLOCKED.** The text, the channels and the retention periods are the owner's and a lawyer's
decision. The local texts are synthetic. No message can be sent: there is no sender.

## Rules the system enforces

| Rule | How |
|---|---|
| Nothing is ticked in advance | no row = no consent |
| Only the customer agrees, in their own session, to the text they saw | `CHECK` in the table; the version must be the current one (409 `CONSENT_TEXT_CHANGED`) |
| Channel by channel: push, SMS, Telegram, email | one journal row per decision |
| Evidence | type, channel, state, time given, time withdrawn, text version, source (customer / staff / account deleted) |
| Withdrawal at any moment, never rate-limited | «Profil → Reklama xabarlari», or staff at the customer's request |
| Withdrawal stops what is waiting | trigger, same transaction: `queued` → `blocked` |
| Checked again right before sending | `/admin/crm/marketing/release`; the database refuses `cleared` without a live consent |
| New purpose → asked again | the owner marks the new text «Avvalgi roziliklar bekor boʻlsin» (the default choice) |
| Production uses only an approved text | `source='owner'` |
| The journal is not rewritten | append-only triggers |

## Not marketing

Order status, delivery, payment and sign-in messages (`push.ts`, SMS and email codes) do not look at this consent and are sent as
before. Test C delivers such a message to a customer who refused everything. Never put an advertisement into them.

## Account deletion

The existing deletion blanks the login identity. With the CRM the same transaction also erases the text of staff notes and cases
and withdraws every consent. What stays: orders and payments, the points ledger, dates and states of cases, the consent journal —
all linked to an anonymous row. Order rows still contain the name, phone and address given for that order (existing behaviour,
stated in `/privacy`).

## Decisions needed (BLOCKED)

1. Consent text (uz, ru) and who the sender is. 2. Channels. 3. How long to keep the consent journal after withdrawal or deletion.
4. How long to keep notes and closed cases. 5. Whether order rows lose the contact data after the legal period, and what that
period is. 6. `/privacy`: add staff notes, cases and marketing consent before the flag is switched on (the page is unchanged now).
