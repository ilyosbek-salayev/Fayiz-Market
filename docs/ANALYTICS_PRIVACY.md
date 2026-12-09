# Analytics privacy rules (binding)

Architecture: [ANALYTICS_ARCHITECTURE.md](ANALYTICS_ARCHITECTURE.md). Public text: `GET /privacy` (apps/api/src/legal.ts).

## Never collected (enforced in code, tested)

Passwords, tokens, phone numbers, e-mail, names, addresses, full IP addresses, precise location, payment details,
messages, form input values, keystrokes, screen recordings, device fingerprints, advertising IDs.

- Event names, screens and button targets are **whitelists** (`CLIENT_EVENTS`, `SCREENS`, `BUTTONS`); anything else is
  rejected or not counted. There is no generic click or input tracking.
- Order, payment and confirmation events cannot be sent by the app; they are read from `orders`/`payments`.
- Search text: only for `search_no_results`, reduced by `cleanTerm` (lower case, ≤4 words, ≤40 chars; anything with
  `@` or ≥5 digits is dropped). The dashboard shows a term only when it occurred ≥ 2 times.
- UTM campaign: `[a-z0-9_-]{1,40}`; source is an enum (direct / telegram / instagram / facebook / google / utm / unknown).
  No referrer → `direct`; an unrecognised referrer → `unknown` (never guessed).
- IDs: random values generated on the device (`fayz_an_vid`, `fayz_an_session` in localStorage); clearing app data
  resets them. The rate-limit key uses a truncated SHA-256 of the IP; the IP itself is not stored.

## Access

Aggregates only — the dashboard has no per-visitor timeline. Owner always; managers only if the owner enables
«Menejerlar ham koʻrsin»; couriers never (server-side checks, `/admin/*` responses are `no-store`).

## User control

- Customer: Profil → Maxfiylik → «Anonim statistika» (opt-out; nothing is sent afterwards).
- Owner: Analitika → «Statistika yigʻish» off = global kill switch (`feature_analytics=0`, also in `/storefront`).
- Default is on with disclosure (first-party, pseudonymous, no ads, no sharing). If counsel requires opt-in consent,
  ship the app with the switch off by default — no server change needed.

## Store declarations

Google Play Data safety: *App activity → App interactions, In-app search history* — collected, not shared,
processed ephemerally: no; purpose *Analytics*; optional (user can opt out). Apple: *Usage Data → Product
Interaction*, not linked to identity, not used for tracking. See [GOOGLE_PLAY_RELEASE.md](GOOGLE_PLAY_RELEASE.md).

## Retention

Sessions/visitors 400 days, daily counters 2 years, no raw events. Cleanup never touches orders, accounts or payments.
