---
name: fayz-finance
description: Payment ledger, reconciliation, financial reports and analytics for Fayz Market — Phase 11 work.
---
# Fayz finance

- Sources of truth: `payments`, `payment_transactions`, `orders` (never analytics tables for money).
- Analytics (`apps/api/src/analytics.ts`, docs/ANALYTICS_ARCHITECTURE.md) is for behaviour, not accounting.
- Use stronger review for money logic; every report must reconcile to the ledger in tests.
- Never alter historical payment rows; corrections are new rows with audit entries.
