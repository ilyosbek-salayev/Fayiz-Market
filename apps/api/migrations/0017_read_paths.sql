-- V2.0 Phase 14: indexes for the reads that every visitor, dashboard and courier repeats (docs/v2/RESOURCE_MODEL.md).
-- Additive only: no table, column, row or trigger changes, and the code works with or without them (slower).
-- Cost of writing: one more row per picture of a saved product and per new order, notification, delivery step, payment and
-- registration. Rollback: DROP INDEX of these eight names.

-- Pictures of one product. Without it every product shown reads the whole picture table.
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id, position);
-- «Yangi» order of the catalogue. Stock and price changes do not touch it.
CREATE INDEX IF NOT EXISTS idx_products_newest ON products(active, created_at);
-- The first notice after the day a person was hired (notices.ts).
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
-- A courier's latest deliveries.
CREATE INDEX IF NOT EXISTS idx_deliveries_courier_updated ON deliveries(courier_id, updated_at);
-- Today's, this month's … orders in the dashboard, finance and analytics.
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_paid_at ON orders(paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at);
