-- V2.0 Phase 08: Fayz Commerce Engine (promotions, promo codes, loyalty ledger, order price snapshot, returns).
-- Additive only: new tables, indexes and triggers. No existing column, row or trigger changes, so the previous Worker
-- version and every shipped app keep working on this schema. Amounts are whole soʻm, points are whole numbers.
--
-- Concurrency: D1 runs a batch as one transaction and serialises writers, and a RAISE(ABORT) in any statement rolls the
-- whole batch back. The limits that two checkouts can race for (promo uses, bonus balance, returned units) are therefore
-- checked by triggers inside the transaction that creates the order, never by a read made before it.

-- ---------- Commercial policy (append-only versions; the newest row is in force) ----------
-- 'test' = synthetic values for local work; production uses a policy only when the owner approved it ('owner').
CREATE TABLE IF NOT EXISTS commerce_policy (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  config TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('test','owner')),
  created_by INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Promotions; a row with a code is a promo code ----------
CREATE TABLE IF NOT EXISTS promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_ru TEXT NOT NULL DEFAULT '',
  code TEXT UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('percent','fixed','bxgy','gift','bundle','free_delivery')),
  target TEXT NOT NULL DEFAULT 'items' CHECK(target IN ('items','cart')),
  campaign TEXT NOT NULL DEFAULT 'regular' CHECK(campaign IN ('regular','temporary','seasonal')),
  audience TEXT NOT NULL DEFAULT 'all' CHECK(audience IN ('all','customers','first','repeat')),
  rules TEXT NOT NULL,
  stackable INTEGER NOT NULL DEFAULT 0 CHECK(stackable IN (0,1)),
  priority INTEGER NOT NULL DEFAULT 0,
  total_limit INTEGER CHECK(total_limit IS NULL OR total_limit > 0),
  customer_limit INTEGER CHECK(customer_limit IS NULL OR customer_limit > 0),
  -- UTC 'YYYY-MM-DD HH:MM:SS'; NULL = open-ended. The apps show and enter them in Asia/Tashkent.
  starts_at TEXT,
  ends_at TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  cancelled_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_promotions_live ON promotions(enabled, code, ends_at);

-- Every saved state of a promotion: what the rule was on a given day stays checkable.
CREATE TABLE IF NOT EXISTS promotion_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promotion_id INTEGER NOT NULL REFERENCES promotions(id),
  version INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('create','update','enable','disable','cancel')),
  snapshot TEXT NOT NULL,
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(promotion_id, version)
);
CREATE TRIGGER IF NOT EXISTS promotion_history_no_update BEFORE UPDATE ON promotion_history BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS promotion_history_no_delete BEFORE DELETE ON promotion_history BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

-- Append-only: 'use' when an order applied the promotion, 'release' when that order was cancelled.
CREATE TABLE IF NOT EXISTS promotion_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('use','release')),
  promotion_id INTEGER NOT NULL REFERENCES promotions(id),
  promotion_version INTEGER NOT NULL,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  customer_id INTEGER REFERENCES customers(id),
  -- SHA-256 of the order phone (per-customer limit of guest orders); the number itself stays only in the order.
  phone_key TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0 CHECK(amount >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(promotion_id, order_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_redemptions_order ON promotion_redemptions(order_id);
CREATE INDEX IF NOT EXISTS idx_redemptions_phone ON promotion_redemptions(promotion_id, phone_key);
CREATE TRIGGER IF NOT EXISTS redemption_no_update BEFORE UPDATE ON promotion_redemptions BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS redemption_no_delete BEFORE DELETE ON promotion_redemptions BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS redemption_use_check BEFORE INSERT ON promotion_redemptions WHEN NEW.kind='use' BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM promotions p WHERE p.id=NEW.promotion_id AND p.version=NEW.promotion_version
    AND p.enabled=1 AND p.cancelled_at IS NULL
    AND (p.starts_at IS NULL OR p.starts_at<=datetime('now')) AND (p.ends_at IS NULL OR p.ends_at>datetime('now')))
    THEN RAISE(ABORT, 'PROMO_CHANGED') END;
  SELECT CASE WHEN (SELECT total_limit FROM promotions WHERE id=NEW.promotion_id) IS NOT NULL
    AND (SELECT COALESCE(SUM(CASE kind WHEN 'use' THEN 1 ELSE -1 END),0) FROM promotion_redemptions WHERE promotion_id=NEW.promotion_id)
      >= (SELECT total_limit FROM promotions WHERE id=NEW.promotion_id)
    THEN RAISE(ABORT, 'PROMO_LIMIT') END;
  SELECT CASE WHEN (SELECT customer_limit FROM promotions WHERE id=NEW.promotion_id) IS NOT NULL
    AND (SELECT COALESCE(SUM(CASE kind WHEN 'use' THEN 1 ELSE -1 END),0) FROM promotion_redemptions
      WHERE promotion_id=NEW.promotion_id AND (phone_key=NEW.phone_key OR (NEW.customer_id IS NOT NULL AND customer_id=NEW.customer_id)))
      >= (SELECT customer_limit FROM promotions WHERE id=NEW.promotion_id)
    THEN RAISE(ABORT, 'PROMO_CUSTOMER_LIMIT') END;
  -- Two simultaneous "first" orders of one account: the second one is no longer the first.
  SELECT CASE WHEN (SELECT audience FROM promotions WHERE id=NEW.promotion_id)='first'
    AND (NEW.customer_id IS NULL OR EXISTS(SELECT 1 FROM orders WHERE customer_id=NEW.customer_id AND id!=NEW.order_id AND status!='cancelled'))
    THEN RAISE(ABORT, 'PROMO_NOT_FIRST') END;
END;

-- ---------- Price snapshot of an order (immutable) ----------
CREATE TABLE IF NOT EXISTS order_pricing (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  policy_version INTEGER NOT NULL REFERENCES commerce_policy(version),
  subtotal INTEGER NOT NULL CHECK(subtotal >= 0),
  product_discount INTEGER NOT NULL DEFAULT 0 CHECK(product_discount >= 0),
  cart_discount INTEGER NOT NULL DEFAULT 0 CHECK(cart_discount >= 0),
  promo_discount INTEGER NOT NULL DEFAULT 0 CHECK(promo_discount >= 0),
  bonus_points INTEGER NOT NULL DEFAULT 0 CHECK(bonus_points >= 0),
  bonus_amount INTEGER NOT NULL DEFAULT 0 CHECK(bonus_amount >= 0),
  delivery_base INTEGER NOT NULL DEFAULT 0 CHECK(delivery_base >= 0),
  delivery_discount INTEGER NOT NULL DEFAULT 0 CHECK(delivery_discount >= 0),
  delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee >= 0),
  -- 1 = a promotion promised free delivery: staff cannot add a courier fee later.
  free_delivery INTEGER NOT NULL DEFAULT 0 CHECK(free_delivery IN (0,1)),
  total INTEGER NOT NULL CHECK(total >= 0),
  promo_code TEXT NOT NULL DEFAULT '',
  -- Points this order will earn, fixed at checkout under the policy of that moment.
  earn_points INTEGER NOT NULL DEFAULT 0 CHECK(earn_points >= 0),
  earn_when TEXT NOT NULL DEFAULT 'delivered_paid' CHECK(earn_when IN ('delivered','paid','delivered_paid')),
  ttl_days INTEGER NOT NULL DEFAULT 0 CHECK(ttl_days >= 0),
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(delivery_fee = delivery_base - delivery_discount),
  CHECK(total = subtotal - product_discount - cart_discount - promo_discount - bonus_amount + delivery_fee),
  CHECK(product_discount + cart_discount + promo_discount + bonus_amount <= subtotal)
);
CREATE TRIGGER IF NOT EXISTS order_pricing_check BEFORE INSERT ON order_pricing BEGIN
  SELECT CASE WHEN (SELECT total FROM orders WHERE id=NEW.order_id) IS NOT NEW.total
    OR (SELECT delivery_fee FROM orders WHERE id=NEW.order_id) IS NOT NEW.delivery_fee
    OR (SELECT SUM(price*quantity) FROM order_items WHERE order_id=NEW.order_id) IS NOT NEW.subtotal
    THEN RAISE(ABORT, 'PRICING_MISMATCH') END;
END;
CREATE TRIGGER IF NOT EXISTS order_pricing_no_update BEFORE UPDATE ON order_pricing BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS order_pricing_no_delete BEFORE DELETE ON order_pricing BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

-- ---------- Loyalty points: append-only ledger; balance = SUM(points) ----------
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK(kind IN ('EARN','REDEEM','REVERSE','EXPIRE','ADJUST')),
  reverses TEXT CHECK(reverses IN ('EARN','REDEEM')),
  points INTEGER NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  -- EXPIRE: the ledger row whose unspent points expired.
  lot_id INTEGER REFERENCES loyalty_ledger(id),
  expires_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  admin_id INTEGER REFERENCES admins(id),
  idem_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((kind='EARN' AND points>0) OR (kind='REDEEM' AND points<0) OR (kind='EXPIRE' AND points<0 AND lot_id IS NOT NULL)
    OR (kind='REVERSE' AND ((reverses='REDEEM' AND points>0) OR (reverses='EARN' AND points<0)))
    OR (kind='ADJUST' AND points!=0 AND admin_id IS NOT NULL AND length(note)>=5))
);
CREATE INDEX IF NOT EXISTS idx_loyalty_customer ON loyalty_ledger(customer_id, id);
CREATE INDEX IF NOT EXISTS idx_loyalty_order ON loyalty_ledger(order_id) WHERE order_id IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS loyalty_no_update BEFORE UPDATE ON loyalty_ledger BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS loyalty_no_delete BEFORE DELETE ON loyalty_ledger BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS loyalty_balance_check BEFORE INSERT ON loyalty_ledger WHEN NEW.points<0 BEGIN
  SELECT CASE WHEN (SELECT COALESCE(SUM(points),0) FROM loyalty_ledger WHERE customer_id=NEW.customer_id)+NEW.points<0 THEN RAISE(ABORT, 'BONUS_INSUFFICIENT') END;
END;

-- ---------- Order lifecycle → ledger (same transaction as the status change, whichever code path made it) ----------
-- Earned once, when the order reaches the state fixed in its snapshot.
CREATE TRIGGER IF NOT EXISTS commerce_order_earn AFTER UPDATE OF status, payment_status ON orders
WHEN NEW.customer_id IS NOT NULL AND NEW.status!='cancelled' AND NEW.payment_status!='refunded' AND (NEW.status='delivered' OR NEW.payment_status='paid') BEGIN
  INSERT INTO loyalty_ledger(customer_id,kind,points,order_id,expires_at,idem_key)
    SELECT NEW.customer_id,'EARN',p.earn_points,NEW.id,CASE WHEN p.ttl_days>0 THEN datetime('now','+'||p.ttl_days||' days') END,'earn:'||NEW.id
    FROM order_pricing p WHERE p.order_id=NEW.id AND p.earn_points>0
      AND ((p.earn_when='delivered' AND NEW.status='delivered') OR (p.earn_when='paid' AND NEW.payment_status='paid')
        OR (p.earn_when='delivered_paid' AND NEW.status='delivered' AND NEW.payment_status='paid'))
      AND NOT EXISTS(SELECT 1 FROM loyalty_ledger WHERE idem_key='earn:'||NEW.id);
END;
-- Cancelled: the promo use is free again and redeemed points return, exactly once.
CREATE TRIGGER IF NOT EXISTS commerce_order_cancelled AFTER UPDATE OF status ON orders WHEN NEW.status='cancelled' AND OLD.status!='cancelled' BEGIN
  INSERT INTO promotion_redemptions(kind,promotion_id,promotion_version,order_id,customer_id,phone_key,amount)
    SELECT 'release',u.promotion_id,u.promotion_version,u.order_id,u.customer_id,u.phone_key,u.amount FROM promotion_redemptions u
    WHERE u.order_id=NEW.id AND u.kind='use' AND NOT EXISTS(SELECT 1 FROM promotion_redemptions r WHERE r.order_id=u.order_id AND r.promotion_id=u.promotion_id AND r.kind='release');
  INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,expires_at,idem_key)
    SELECT l.customer_id,'REVERSE','REDEEM',-SUM(l.points),NEW.id,(SELECT CASE WHEN ttl_days>0 THEN datetime('now','+'||ttl_days||' days') END FROM order_pricing WHERE order_id=NEW.id),'cancel:'||NEW.id||':redeem'
    FROM loyalty_ledger l WHERE l.order_id=NEW.id AND (l.kind='REDEEM' OR l.reverses='REDEEM') GROUP BY l.customer_id HAVING SUM(l.points)<0;
  INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,idem_key)
    SELECT e.customer_id,'REVERSE','EARN',-MIN(e.net,e.balance),NEW.id,'cancel:'||NEW.id||':earn'
    FROM (SELECT l.customer_id,SUM(l.points) AS net,(SELECT COALESCE(SUM(points),0) FROM loyalty_ledger b WHERE b.customer_id=l.customer_id) AS balance
      FROM loyalty_ledger l WHERE l.order_id=NEW.id AND (l.kind='EARN' OR l.reverses='EARN') GROUP BY l.customer_id) e WHERE MIN(e.net,e.balance)>0;
END;
-- Refunded in full: what partial returns have not given back yet. Earned points are taken back down to a zero balance.
CREATE TRIGGER IF NOT EXISTS commerce_order_refunded AFTER UPDATE OF payment_status ON orders WHEN NEW.payment_status='refunded' AND OLD.payment_status!='refunded' BEGIN
  INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,expires_at,idem_key)
    SELECT l.customer_id,'REVERSE','REDEEM',-SUM(l.points),NEW.id,(SELECT CASE WHEN ttl_days>0 THEN datetime('now','+'||ttl_days||' days') END FROM order_pricing WHERE order_id=NEW.id),'refund:'||NEW.id||':redeem'
    FROM loyalty_ledger l WHERE l.order_id=NEW.id AND (l.kind='REDEEM' OR l.reverses='REDEEM') GROUP BY l.customer_id HAVING SUM(l.points)<0;
  INSERT INTO loyalty_ledger(customer_id,kind,reverses,points,order_id,idem_key)
    SELECT e.customer_id,'REVERSE','EARN',-MIN(e.net,e.balance),NEW.id,'refund:'||NEW.id||':earn'
    FROM (SELECT l.customer_id,SUM(l.points) AS net,(SELECT COALESCE(SUM(points),0) FROM loyalty_ledger b WHERE b.customer_id=l.customer_id) AS balance
      FROM loyalty_ledger l WHERE l.order_id=NEW.id AND (l.kind='EARN' OR l.reverses='EARN') GROUP BY l.customer_id) e WHERE MIN(e.net,e.balance)>0;
END;

-- ---------- Partial returns (record of what is owed back; stock is corrected separately by staff) ----------
CREATE TABLE IF NOT EXISTS order_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  -- A repeated request (same id) finds the return it already made; (order_id, seq) serialises simultaneous ones.
  request_id TEXT NOT NULL UNIQUE,
  seq INTEGER NOT NULL,
  money INTEGER NOT NULL CHECK(money >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK(discount >= 0),
  bonus_points INTEGER NOT NULL DEFAULT 0 CHECK(bonus_points >= 0),
  earn_reversed INTEGER NOT NULL DEFAULT 0 CHECK(earn_reversed >= 0),
  reason TEXT NOT NULL,
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(order_id, seq)
);
CREATE TABLE IF NOT EXISTS order_return_items (
  return_id INTEGER NOT NULL REFERENCES order_returns(id),
  order_item_id INTEGER NOT NULL REFERENCES order_items(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  money INTEGER NOT NULL CHECK(money >= 0),
  PRIMARY KEY(return_id, order_item_id)
);
CREATE INDEX IF NOT EXISTS idx_return_items_item ON order_return_items(order_item_id);
CREATE TRIGGER IF NOT EXISTS order_return_check BEFORE INSERT ON order_returns BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND status='delivered' AND payment_status='paid') THEN RAISE(ABORT, 'RETURN_NOT_ALLOWED') END;
END;
CREATE TRIGGER IF NOT EXISTS order_return_item_check BEFORE INSERT ON order_return_items BEGIN
  SELECT CASE WHEN (SELECT order_id FROM order_items WHERE id=NEW.order_item_id) IS NOT (SELECT order_id FROM order_returns WHERE id=NEW.return_id)
    OR (SELECT COALESCE(SUM(quantity),0) FROM order_return_items WHERE order_item_id=NEW.order_item_id)+NEW.quantity > (SELECT quantity FROM order_items WHERE id=NEW.order_item_id)
    THEN RAISE(ABORT, 'RETURN_EXCEEDS') END;
END;
CREATE TRIGGER IF NOT EXISTS order_returns_no_update BEFORE UPDATE ON order_returns BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS order_returns_no_delete BEFORE DELETE ON order_returns BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS order_return_items_no_update BEFORE UPDATE ON order_return_items BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS order_return_items_no_delete BEFORE DELETE ON order_return_items BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
