# Database inventory — D1 `fayz-market` (read-only, 2026-12-13)

Policy and procedures: [DATABASE_POLICY.md](../DATABASE_POLICY.md). No production record was modified in Phase 01.

## Migrations

`apps/api/migrations/0001_initial` … `0011_analytics` — 11 applied, **0 pending**
(`wrangler d1 migrations list --remote`: "No migrations to apply"). Lock file `apps/api/migrations.lock.json`
(guarded by `migrations.test.ts`); `/health` requires `0011_analytics.sql` = applied.

## Size and activity

397 kB (Free max 500 MB per DB, 5 GB per account). Last 24 h: 82 read queries, 547 rows read, 0 writes.
Read replication disabled.

## Tables and row counts (aggregates only — no personal data)

| Group | Tables (rows) |
|---|---|
| Staff & sessions | admins 3, sessions 11, login_attempts 3, audit_log 23, rate_limits 13 |
| Customers | customers 0, customer_sessions 0, otp_codes 0, email_codes 0, telegram_auth_replays 0 |
| Catalogue | categories 4, products 3, product_images 3, product_variants 0, product_reviews 4, inventory_adjustments 0 |
| Orders | orders 8, order_items 11, order_events 48, order_views 3 |
| Payments | payments 5, payment_transactions 0 |
| Delivery | deliveries 1, delivery_locations 0, courier_ratings 1 |
| Notifications | notifications 11, push_tokens 2, push_deliveries 2 |
| Config | settings 38, banners 0, brand_logo_history 1, integration_secrets 0 |
| Analytics | analytics_sessions 2, analytics_visitors 2, analytics_daily 12, analytics_orders 0 |
| System | d1_migrations 11 |

## Integrity (restored copy, see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md))

`PRAGMA integrity_check` ok · `PRAGMA foreign_key_check` no orphans · total stock 20, none negative · 3 admins all
with password hashes. Invariants (stock, prices) are also enforced by SQL triggers from `0002_invariants.sql`.

## Indexes and relationships

The migrations define 27 indexes and 24 triggers. Foreign keys (from the migration SQL): products→categories;
product_images/product_variants/inventory_adjustments→products; product_reviews→products/orders/customers;
order_items→orders/products; order_events, order_views, payments, payment_transactions, deliveries,
delivery_locations, courier_ratings, analytics_orders→orders; sessions, banners, brand_logo_history,
integration_secrets, payments, deliveries, courier_ratings, order_views, inventory_adjustments→admins;
customer_sessions, telegram_auth_replays→customers. `push_tokens`, `notifications`, `rate_limits`, `settings` have no
FK. Phase 02 task DB-001: check every hot query plan (`EXPLAIN QUERY PLAN`) on the restored copy.

## R2

`fayz-market-images` (private; served by `GET /images/:key`, content-hash keys). 3 product images referenced by the
database, all downloaded successfully in the snapshot. Release APKs under `releases/`.
