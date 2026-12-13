---
name: fayz-customer-ux
description: Customer app usability work (catalog, search, cart, checkout, tracking, profile) without changing the Fayz brand.
---
# Fayz customer UX

- Code: `apps/customer/src` (`main.tsx`, `storefront.tsx`, `product.tsx`, `address.tsx`, `account.tsx`), components
  in `packages/ui`. Tokens in `packages/ui/src/tokens.css`; themes yellow/black — keep brand colours and logos.
- Backlog: `docs/v2/UX_AUDIT.md` (UX-C*). Targets: tap areas ≥ 44 px, text ≥ 12 px, ellipsis instead of clipping,
  empty/error/offline states with retry, Android back via `packages/ui/src/back.ts`.
- Check 360/390 px, tablet, light/dark; run `node scripts/build-pwa.mjs && node scripts/ui-qa/full-audit.mjs`.
- Uzbek (Latin, oʻ/gʻ) is the default language; Russian is planned (UX-C06).
