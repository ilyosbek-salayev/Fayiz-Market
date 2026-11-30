-- 1.2.4: per-admin "seen" state for orders, push registrations bound to the login session, push delivery records.
-- Additive only: no table is dropped or rebuilt, no existing row changes. Older apps (1.2.3 and earlier) keep working:
-- they never read these tables, and push_tokens.session_hash is nullable.

-- Which admin has opened which order (the «unread» badge). Synced across all devices of the same account.
CREATE TABLE IF NOT EXISTS order_views (
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  viewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (admin_id, order_id)
);
CREATE INDEX IF NOT EXISTS idx_orders_status_id ON orders(status, id);

-- A device token belongs to the session that registered it: signing out (or a revoked/expired session) stops
-- pushes to that phone even if the app never gets to say goodbye.
ALTER TABLE push_tokens ADD COLUMN session_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_push_tokens_session ON push_tokens(session_hash);

-- One row per (notification, device): a notification is pushed to a device at most once; failures are counted.
CREATE TABLE IF NOT EXISTS push_deliveries (
  notification_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','invalid')),
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (notification_id, token_hash)
);
