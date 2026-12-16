-- V2.0 Phase 10: inventory — stock journal, reservations, SKU/barcodes, suppliers, receipts, stock counts.
-- Additive only. products.stock / product_variants.stock keep their meaning (units that can be sold NOW: taken at checkout,
-- given back by a cancellation) and every existing stock trigger stays as it is. The journal next to them is written by new
-- triggers, so it is complete whichever Worker version or app makes the change.
--   on the shelf and in orders = available (the stock column) + reserved (ordered, not handed over yet) + damaged

-- Every stock trigger of an order reads its items; until now that was a full table scan.
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

-- ---------- Owner's decisions (no defaults) ----------
CREATE TABLE IF NOT EXISTS inventory_policy (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  config TEXT NOT NULL CHECK(json_valid(config)),
  source TEXT NOT NULL CHECK(source IN ('test','owner')),
  created_by INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS inventory_policy_no_update BEFORE UPDATE ON inventory_policy BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS inventory_policy_no_delete BEFORE DELETE ON inventory_policy BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TABLE IF NOT EXISTS inventory_access (
  admin_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
  caps TEXT NOT NULL CHECK(json_valid(caps)),
  updated_by INTEGER REFERENCES admins(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Codes and limits of one stock unit (product, or one variant; variant_id 0 = product without variants) ----------
-- No foreign keys to variants: an older admin app may still delete an unused variant (the triggers below clean up).
CREATE TABLE IF NOT EXISTS stock_items (
  product_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL DEFAULT 0,
  sku TEXT UNIQUE CHECK(sku IS NULL OR length(sku) BETWEEN 1 AND 40),
  min_stock INTEGER CHECK(min_stock IS NULL OR min_stock >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(product_id, variant_id)
);
CREATE TABLE IF NOT EXISTS stock_barcodes (
  code TEXT PRIMARY KEY CHECK(length(code) BETWEEN 4 AND 64),
  product_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_stock_barcodes_item ON stock_barcodes(product_id, variant_id);

-- ---------- Journal: append-only. SUM(available) of a unit always equals its stock column ----------
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  damaged INTEGER NOT NULL DEFAULT 0,
  -- 1 = inserting this row changes the stock column; 0 = an older trigger already did, the row records it.
  applied INTEGER NOT NULL CHECK(applied IN (0,1)),
  order_id INTEGER,
  order_item_id INTEGER,
  -- 'receipt:12', 'count:3', 'import:<id>', 'adjustment:7'
  document TEXT NOT NULL DEFAULT '',
  unit_cost INTEGER CHECK(unit_cost IS NULL OR unit_cost >= 0),
  reason TEXT NOT NULL DEFAULT '',
  admin_id INTEGER REFERENCES admins(id),
  idem_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(CASE kind
    WHEN 'OPENING' THEN available>0 AND reserved=0 AND damaged=0
    WHEN 'RESERVE' THEN reserved>0 AND available=-reserved AND damaged=0
    WHEN 'RELEASE' THEN reserved<0 AND available=-reserved AND damaged=0
    WHEN 'SALE' THEN reserved<0 AND available=0 AND damaged=0
    WHEN 'RECEIPT' THEN available>0 AND reserved=0 AND damaged=0
    WHEN 'SUPPLIER_RETURN' THEN available<0 AND reserved=0 AND damaged=0
    WHEN 'RETURN' THEN available>0 AND reserved=0 AND damaged=0 AND order_item_id IS NOT NULL
    WHEN 'RETURN_DAMAGED' THEN damaged>0 AND available=0 AND reserved=0 AND order_item_id IS NOT NULL
    WHEN 'DAMAGE' THEN damaged>0 AND available=-damaged AND reserved=0
    WHEN 'REPAIR' THEN damaged<0 AND available=-damaged AND reserved=0
    WHEN 'WRITE_OFF' THEN damaged<0 AND available=0 AND reserved=0
    WHEN 'COUNT' THEN available!=0 AND reserved=0 AND damaged=0
    WHEN 'ADJUST' THEN available!=0 AND reserved=0 AND damaged=0
    WHEN 'REMOVED' THEN reserved=0
    ELSE 0 END)
);
CREATE INDEX IF NOT EXISTS idx_movements_item ON stock_movements(product_id, variant_id, id);
CREATE INDEX IF NOT EXISTS idx_movements_order_item ON stock_movements(order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_movements_damaged ON stock_movements(product_id, variant_id, damaged) WHERE damaged!=0;
CREATE TRIGGER IF NOT EXISTS movements_no_update BEFORE UPDATE ON stock_movements BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS movements_no_delete BEFORE DELETE ON stock_movements BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS movement_check BEFORE INSERT ON stock_movements WHEN NEW.applied=1 BEGIN
  SELECT CASE WHEN NEW.kind IN ('OPENING','RESERVE','RELEASE','SALE','REMOVED') THEN RAISE(ABORT, 'MOVEMENT_KIND') END;
  SELECT CASE WHEN NEW.variant_id=0 AND EXISTS(SELECT 1 FROM product_variants WHERE product_id=NEW.product_id AND active=1) THEN RAISE(ABORT, 'VARIANT_REQUIRED') END;
  -- A missing row gives NULL: refused as well.
  SELECT CASE WHEN COALESCE(CASE WHEN NEW.variant_id=0 THEN (SELECT stock FROM products WHERE id=NEW.product_id)
    ELSE (SELECT stock FROM product_variants WHERE id=NEW.variant_id AND product_id=NEW.product_id) END+NEW.available,-1)<0 THEN RAISE(ABORT, 'STOCK_CONFLICT') END;
  SELECT CASE WHEN NEW.damaged<0 AND (SELECT COALESCE(SUM(damaged),0) FROM stock_movements WHERE product_id=NEW.product_id AND variant_id=NEW.variant_id AND damaged!=0)+NEW.damaged<0 THEN RAISE(ABORT, 'STOCK_CONFLICT') END;
END;
-- Goods of an order come back only after they were handed over, and never more than were sold.
CREATE TRIGGER IF NOT EXISTS movement_return_check BEFORE INSERT ON stock_movements WHEN NEW.kind IN ('RETURN','RETURN_DAMAGED') BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.id=NEW.order_item_id AND i.order_id=NEW.order_id AND o.status='delivered'
    AND i.product_id=NEW.product_id AND COALESCE(i.variant_id,0)=NEW.variant_id) THEN RAISE(ABORT, 'RETURN_NOT_ALLOWED') END;
  SELECT CASE WHEN (SELECT COALESCE(SUM(available+damaged),0) FROM stock_movements WHERE order_item_id=NEW.order_item_id AND kind IN ('RETURN','RETURN_DAMAGED'))+NEW.available+NEW.damaged
    > (SELECT quantity FROM order_items WHERE id=NEW.order_item_id) THEN RAISE(ABORT, 'RETURN_EXCEEDS') END;
END;
CREATE TRIGGER IF NOT EXISTS movement_apply AFTER INSERT ON stock_movements WHEN NEW.applied=1 AND NEW.available!=0 BEGIN
  UPDATE products SET stock=stock+NEW.available,updated_at=CURRENT_TIMESTAMP WHERE id=NEW.product_id AND NEW.variant_id=0;
  UPDATE product_variants SET stock=stock+NEW.available,updated_at=CURRENT_TIMESTAMP WHERE id=NEW.variant_id AND NEW.variant_id!=0;
END;

-- ---------- Reservation of an order: active → committed (handed over) | released (cancelled or expired) ----------
CREATE TABLE IF NOT EXISTS stock_reservations (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','committed','released')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- NULL = does not expire (how the shop works without the owner's policy).
  expires_at TEXT,
  closed_at TEXT,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_reservations_expiry ON stock_reservations(expires_at) WHERE state='active' AND expires_at IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS reservation_final BEFORE UPDATE OF state ON stock_reservations WHEN OLD.state!='active' AND NEW.state!=OLD.state BEGIN SELECT RAISE(ABORT, 'RESERVATION_CLOSED'); END;

-- ---------- Existing events → journal (same transaction, whichever code path made them) ----------
CREATE TRIGGER IF NOT EXISTS stock_log_order AFTER INSERT ON orders BEGIN
  INSERT INTO stock_reservations(order_id) VALUES(NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS stock_log_reserve AFTER INSERT ON order_items BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,reserved,applied,order_id,order_item_id,idem_key)
    VALUES(NEW.product_id,COALESCE(NEW.variant_id,0),'RESERVE',-NEW.quantity,NEW.quantity,0,NEW.order_id,NEW.id,'reserve:'||NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS stock_log_confirmed AFTER UPDATE OF status ON orders WHEN NEW.status='confirmed' AND OLD.status!='confirmed' BEGIN
  -- Staff took the order: from here only a person gives the goods back.
  UPDATE stock_reservations SET expires_at=NULL WHERE order_id=NEW.id AND state='active';
END;
CREATE TRIGGER IF NOT EXISTS stock_log_release AFTER UPDATE OF status ON orders WHEN NEW.status='cancelled' AND OLD.status!='cancelled' BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,reserved,applied,order_id,order_item_id,idem_key)
    SELECT i.product_id,COALESCE(i.variant_id,0),'RELEASE',i.quantity,-i.quantity,0,NEW.id,i.id,'release:'||i.id FROM order_items i WHERE i.order_id=NEW.id;
  UPDATE stock_reservations SET state='released',closed_at=CURRENT_TIMESTAMP,reason='cancelled' WHERE order_id=NEW.id AND state='active';
END;
CREATE TRIGGER IF NOT EXISTS stock_log_sale AFTER UPDATE OF status ON orders WHEN NEW.status='delivered' AND OLD.status!='delivered' BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,reserved,applied,order_id,order_item_id,idem_key)
    SELECT i.product_id,COALESCE(i.variant_id,0),'SALE',-i.quantity,0,NEW.id,i.id,'sale:'||i.id FROM order_items i WHERE i.order_id=NEW.id;
  UPDATE stock_reservations SET state='committed',closed_at=CURRENT_TIMESTAMP,reason='delivered' WHERE order_id=NEW.id AND state='active';
END;
CREATE TRIGGER IF NOT EXISTS stock_log_adjustment AFTER INSERT ON inventory_adjustments WHEN NEW.delta!=0 BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,document,reason,admin_id,idem_key)
    VALUES(NEW.product_id,COALESCE(NEW.variant_id,0),'ADJUST',NEW.delta,0,'adjustment:'||NEW.id,NEW.reason,NEW.admin_id,'adjustment:'||NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS stock_log_product AFTER INSERT ON products WHEN NEW.stock>0 BEGIN
  INSERT INTO stock_movements(product_id,kind,available,applied,reason,idem_key) VALUES(NEW.id,'OPENING',NEW.stock,0,'Mahsulot yaratildi','opening:p'||NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS stock_log_variant AFTER INSERT ON product_variants WHEN NEW.stock>0 BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,reason,idem_key) VALUES(NEW.product_id,NEW.id,'OPENING',NEW.stock,0,'Variant yaratildi','opening:v'||NEW.id);
END;
-- A product or variant that was never ordered may be deleted: its units leave the journal too.
CREATE TRIGGER IF NOT EXISTS stock_log_product_removed AFTER DELETE ON products BEGIN
  INSERT INTO stock_movements(product_id,kind,available,damaged,applied,reason,idem_key)
    SELECT OLD.id,'REMOVED',-COALESCE(SUM(available),0),-COALESCE(SUM(damaged),0),0,'Mahsulot oʻchirildi','removed:p'||OLD.id FROM stock_movements WHERE product_id=OLD.id AND variant_id=0 HAVING COUNT(*)>0;
  DELETE FROM stock_items WHERE product_id=OLD.id; DELETE FROM stock_barcodes WHERE product_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS stock_log_variant_removed AFTER DELETE ON product_variants BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,damaged,applied,reason,idem_key)
    SELECT OLD.product_id,OLD.id,'REMOVED',-COALESCE(SUM(available),0),-COALESCE(SUM(damaged),0),0,'Variant oʻchirildi','removed:v'||OLD.id FROM stock_movements WHERE product_id=OLD.product_id AND variant_id=OLD.id HAVING COUNT(*)>0;
  DELETE FROM stock_items WHERE product_id=OLD.product_id AND variant_id=OLD.id; DELETE FROM stock_barcodes WHERE product_id=OLD.product_id AND variant_id=OLD.id;
END;

-- ---------- Suppliers and receipts ----------
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 'return' = goods sent back to the supplier of `origin_id`.
  kind TEXT NOT NULL DEFAULT 'receipt' CHECK(kind IN ('receipt','return')),
  origin_id INTEGER REFERENCES stock_receipts(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','cancelled')),
  received_on TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  request_id TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_by INTEGER REFERENCES admins(id),
  posted_at TEXT,
  CHECK((kind='return')=(origin_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_receipts_origin ON stock_receipts(origin_id) WHERE origin_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS stock_receipt_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id INTEGER NOT NULL REFERENCES stock_receipts(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  variant_id INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
  -- Price of one unit in this delivery, whole soʻm. NULL = not entered (never a guessed zero).
  unit_cost INTEGER CHECK(unit_cost IS NULL OR unit_cost >= 0),
  UNIQUE(receipt_id, product_id, variant_id)
);
CREATE TRIGGER IF NOT EXISTS receipt_posted_final BEFORE UPDATE ON stock_receipts WHEN OLD.status!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS receipt_no_delete BEFORE DELETE ON stock_receipts BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS receipt_items_insert BEFORE INSERT ON stock_receipt_items WHEN (SELECT status FROM stock_receipts WHERE id=NEW.receipt_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS receipt_items_update BEFORE UPDATE ON stock_receipt_items WHEN (SELECT status FROM stock_receipts WHERE id=OLD.receipt_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS receipt_items_delete BEFORE DELETE ON stock_receipt_items WHEN (SELECT status FROM stock_receipts WHERE id=OLD.receipt_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS receipt_post_check BEFORE UPDATE OF status ON stock_receipts WHEN NEW.status='posted' AND OLD.status='draft' BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stock_receipt_items WHERE receipt_id=NEW.id) THEN RAISE(ABORT, 'DOCUMENT_EMPTY') END;
  SELECT CASE WHEN NEW.kind='return' AND EXISTS(SELECT 1 FROM stock_receipt_items i WHERE i.receipt_id=NEW.id AND i.quantity
    + (SELECT COALESCE(SUM(x.quantity),0) FROM stock_receipt_items x JOIN stock_receipts r ON r.id=x.receipt_id WHERE r.origin_id=NEW.origin_id AND r.status='posted' AND x.product_id=i.product_id AND x.variant_id=i.variant_id)
    > (SELECT COALESCE(SUM(q.quantity),0) FROM stock_receipt_items q WHERE q.receipt_id=NEW.origin_id AND q.product_id=i.product_id AND q.variant_id=i.variant_id))
    THEN RAISE(ABORT, 'RETURN_EXCEEDS') END;
END;
CREATE TRIGGER IF NOT EXISTS receipt_post AFTER UPDATE OF status ON stock_receipts WHEN NEW.status='posted' AND OLD.status='draft' BEGIN
  INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,document,unit_cost,reason,admin_id,idem_key)
    SELECT i.product_id,i.variant_id,CASE NEW.kind WHEN 'receipt' THEN 'RECEIPT' ELSE 'SUPPLIER_RETURN' END,CASE NEW.kind WHEN 'receipt' THEN i.quantity ELSE -i.quantity END,1,
      'receipt:'||NEW.id,i.unit_cost,NEW.note,NEW.posted_by,'receipt:'||NEW.id||':'||i.id FROM stock_receipt_items i WHERE i.receipt_id=NEW.id ORDER BY i.id;
END;

-- ---------- Stock count ----------
CREATE TABLE IF NOT EXISTS stock_counts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  request_id TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_by INTEGER REFERENCES admins(id),
  posted_at TEXT
);
CREATE TABLE IF NOT EXISTS stock_count_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  count_id INTEGER NOT NULL REFERENCES stock_counts(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  variant_id INTEGER NOT NULL DEFAULT 0,
  -- What the system expected in the shop when this line was counted. Only the difference is posted, so sales made
  -- between counting and posting stay correct.
  expected INTEGER NOT NULL CHECK(expected >= 0),
  counted INTEGER NOT NULL CHECK(counted BETWEEN 0 AND 1000000),
  UNIQUE(count_id, product_id, variant_id)
);
CREATE TRIGGER IF NOT EXISTS count_posted_final BEFORE UPDATE ON stock_counts WHEN OLD.status!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS count_no_delete BEFORE DELETE ON stock_counts BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS count_items_insert BEFORE INSERT ON stock_count_items WHEN (SELECT status FROM stock_counts WHERE id=NEW.count_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS count_items_update BEFORE UPDATE ON stock_count_items WHEN (SELECT status FROM stock_counts WHERE id=OLD.count_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS count_items_delete BEFORE DELETE ON stock_count_items WHEN (SELECT status FROM stock_counts WHERE id=OLD.count_id)!='draft' BEGIN SELECT RAISE(ABORT, 'DOCUMENT_CLOSED'); END;
CREATE TRIGGER IF NOT EXISTS count_post AFTER UPDATE OF status ON stock_counts WHEN NEW.status='posted' AND OLD.status='draft' BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stock_count_items WHERE count_id=NEW.id) THEN RAISE(ABORT, 'DOCUMENT_EMPTY') END;
  INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,document,reason,admin_id,idem_key)
    SELECT i.product_id,i.variant_id,'COUNT',i.counted-i.expected,1,'count:'||NEW.id,NEW.note,NEW.posted_by,'count:'||NEW.id||':'||i.id FROM stock_count_items i WHERE i.count_id=NEW.id AND i.counted!=i.expected ORDER BY i.id;
END;

-- ---------- Start of the journal for existing data: today's stock plus what open orders already hold ----------
INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,reason,idem_key)
  SELECT p.id,0,'OPENING',p.stock+h.held,0,'Jurnal boshlandi','opening:p'||p.id FROM products p
    JOIN (SELECT x.id,(SELECT COALESCE(SUM(i.quantity),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=x.id AND i.variant_id IS NULL AND o.status IN ('new','confirmed','preparing','shipped')) AS held FROM products x) h ON h.id=p.id
    WHERE p.stock+h.held>0;
INSERT INTO stock_movements(product_id,variant_id,kind,available,applied,reason,idem_key)
  SELECT v.product_id,v.id,'OPENING',v.stock+h.held,0,'Jurnal boshlandi','opening:v'||v.id FROM product_variants v
    JOIN (SELECT x.id,(SELECT COALESCE(SUM(i.quantity),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.variant_id=x.id AND o.status IN ('new','confirmed','preparing','shipped')) AS held FROM product_variants x) h ON h.id=v.id
    WHERE v.stock+h.held>0;
INSERT INTO stock_reservations(order_id,created_at) SELECT id,created_at FROM orders WHERE status IN ('new','confirmed','preparing','shipped');
INSERT INTO stock_movements(product_id,variant_id,kind,available,reserved,applied,order_id,order_item_id,reason,idem_key)
  SELECT i.product_id,COALESCE(i.variant_id,0),'RESERVE',-i.quantity,i.quantity,0,i.order_id,i.id,'Jurnal boshlandi','reserve:'||i.id FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status IN ('new','confirmed','preparing','shipped') ORDER BY i.id;
