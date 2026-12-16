-- V2.0 Phase 12: catalogue search index, customer ↔ shop messages, notification centre.
-- Additive only: no existing table is rebuilt and no existing row changes meaning. While the flags `smart_search`, `chat` and
-- `notification_center` are off no code reads these tables; the previous Worker version keeps running on this schema.

-- ---------- Search ----------
-- One plain row per product with normalised words (apps/api/src/search.ts). Deliberately not FTS5: a virtual table makes the
-- `wrangler d1 export` backup required by docs/DATABASE_POLICY.md fail. It can always be rebuilt; it never holds the only copy.
CREATE TABLE IF NOT EXISTS search_docs (
  product_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  tags TEXT NOT NULL,
  body TEXT NOT NULL
);
-- Products whose words must be written again, whichever Worker version changed them. `mark` is new on every change
-- (below 2^53, so the Worker reads exactly the number that is stored).
CREATE TABLE IF NOT EXISTS search_stale (product_id INTEGER PRIMARY KEY, mark INTEGER NOT NULL);
INSERT OR IGNORE INTO search_stale(product_id,mark) SELECT id,abs(random()%1000000000000) FROM products;
CREATE TRIGGER IF NOT EXISTS search_product_new AFTER INSERT ON products BEGIN
  INSERT INTO search_stale(product_id,mark) VALUES(NEW.id,abs(random()%1000000000000)) ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;
CREATE TRIGGER IF NOT EXISTS search_product_changed AFTER UPDATE OF name,description,category_id,attributes ON products
WHEN NEW.name IS NOT OLD.name OR NEW.description IS NOT OLD.description OR NEW.category_id!=OLD.category_id OR NEW.attributes IS NOT OLD.attributes BEGIN
  INSERT INTO search_stale(product_id,mark) VALUES(NEW.id,abs(random()%1000000000000)) ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;
CREATE TRIGGER IF NOT EXISTS search_product_gone AFTER DELETE ON products BEGIN
  DELETE FROM search_docs WHERE product_id=OLD.id; DELETE FROM search_stale WHERE product_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS search_category_renamed AFTER UPDATE OF name ON categories WHEN NEW.name IS NOT OLD.name BEGIN
  INSERT INTO search_stale(product_id,mark) SELECT id,abs(random()%1000000000000) FROM products WHERE category_id=NEW.id ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;
CREATE TRIGGER IF NOT EXISTS search_variant_new AFTER INSERT ON product_variants BEGIN
  INSERT INTO search_stale(product_id,mark) VALUES(NEW.product_id,abs(random()%1000000000000)) ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;
CREATE TRIGGER IF NOT EXISTS search_variant_changed AFTER UPDATE OF options,active ON product_variants WHEN NEW.options IS NOT OLD.options OR NEW.active!=OLD.active BEGIN
  INSERT INTO search_stale(product_id,mark) VALUES(NEW.product_id,abs(random()%1000000000000)) ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;
CREATE TRIGGER IF NOT EXISTS search_variant_gone AFTER DELETE ON product_variants WHEN EXISTS(SELECT 1 FROM products WHERE id=OLD.product_id) BEGIN
  INSERT INTO search_stale(product_id,mark) VALUES(OLD.product_id,abs(random()%1000000000000)) ON CONFLICT(product_id) DO UPDATE SET mark=excluded.mark;
END;

-- ---------- Messages inside a Phase 09 case ----------
-- Who opened the case. For 'customer' rows `created_by` (NOT NULL since 0013) is only the responsible shop owner's account;
-- every screen and the audit use `origin`.
ALTER TABLE crm_cases ADD COLUMN origin TEXT NOT NULL DEFAULT 'staff' CHECK(origin IN ('staff','customer'));
-- The last message each side has seen: one value per case, so every session of the customer (and every operator) agrees.
ALTER TABLE crm_cases ADD COLUMN customer_read_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_cases ADD COLUMN staff_read_id INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS case_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES crm_cases(id),
  author TEXT NOT NULL CHECK(author IN ('customer','staff')),
  admin_id INTEGER REFERENCES admins(id),
  body TEXT NOT NULL CHECK(length(body)<=1000),
  -- «who:uuid» made by the sending device: a repeated send is the same message.
  send_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((author='staff')=(admin_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_case_messages_case ON case_messages(case_id, id);
CREATE TRIGGER IF NOT EXISTS case_messages_closed BEFORE INSERT ON case_messages WHEN (SELECT status FROM crm_cases WHERE id=NEW.case_id)='closed' BEGIN SELECT RAISE(ABORT, 'CASE_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS case_messages_erase_only BEFORE UPDATE ON case_messages WHEN NEW.body!='' OR NEW.case_id!=OLD.case_id OR NEW.author!=OLD.author OR NEW.send_key!=OLD.send_key OR NEW.admin_id IS NOT OLD.admin_id BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS case_messages_no_delete BEFORE DELETE ON case_messages BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

-- ---------- Notification centre ----------
-- event_key names one business event; the same event can be stored only once per recipient. NULL = written before this phase.
ALTER TABLE notifications ADD COLUMN event_key TEXT;
ALTER TABLE notifications ADD COLUMN case_id INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_event ON notifications(audience, COALESCE(recipient_id,0), event_key) WHERE event_key IS NOT NULL;
-- Read state per person: everything up to `upto_id`, plus single rows after it.
CREATE TABLE IF NOT EXISTS notification_marks (admin_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE, upto_id INTEGER NOT NULL);
INSERT OR IGNORE INTO notification_marks(admin_id,upto_id) SELECT id,(SELECT COALESCE(MAX(id),0) FROM notifications) FROM admins;
CREATE TABLE IF NOT EXISTS notification_reads (
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  notification_id INTEGER NOT NULL,
  PRIMARY KEY(admin_id, notification_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS customer_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_id INTEGER REFERENCES orders(id),
  case_id INTEGER REFERENCES crm_cases(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  event_key TEXT NOT NULL,
  -- The phone push is a separate result: 'none' = no device or no provider, 'off' = this kind is never pushed.
  push TEXT NOT NULL DEFAULT 'pending' CHECK(push IN ('pending','off','none','sent','failed')),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(customer_id, event_key)
);
CREATE INDEX IF NOT EXISTS idx_customer_notices ON customer_notices(customer_id, id);

-- ---------- Account deletion (whichever Worker version handles it), next to crm_customer_deleted of 0013 ----------
CREATE TRIGGER IF NOT EXISTS messages_customer_deleted AFTER UPDATE ON customers
WHEN NEW.name='' AND NEW.phone IS NULL AND NEW.email IS NULL AND NEW.telegram_id IS NULL AND NEW.password_hash IS NULL
  AND (OLD.name!='' OR OLD.phone IS NOT NULL OR OLD.email IS NOT NULL OR OLD.telegram_id IS NOT NULL) BEGIN
  UPDATE case_messages SET body='' WHERE body!='' AND case_id IN (SELECT id FROM crm_cases WHERE customer_id=NEW.id);
  DELETE FROM customer_notices WHERE customer_id=NEW.id;
END;
