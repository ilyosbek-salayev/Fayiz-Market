-- V2.0 Phase 09: CRM — segments policy, staff access, marketing consent, staff notes, customer cases.
-- Additive only: no existing table is rebuilt and no existing row changes. Customers stay in `customers`, purchases in
-- `orders`, points in `loyalty_ledger`, personal offers in `promotions`; nothing is copied. While the flag `crm` is off no
-- code reads these tables; the previous Worker version keeps running on this schema.
-- Rules that must hold whatever code runs (consent before a campaign, erasure on account deletion) are triggers.

-- ---------- Owner's decisions (no defaults: an empty table means «not decided») ----------
CREATE TABLE IF NOT EXISTS crm_policy (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  config TEXT NOT NULL CHECK(json_valid(config)),
  -- 'test' = local/staging values; production accepts only 'owner'.
  source TEXT NOT NULL CHECK(source IN ('test','owner')),
  created_by INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS crm_policy_no_update BEFORE UPDATE ON crm_policy BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS crm_policy_no_delete BEFORE DELETE ON crm_policy BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
-- What a manager may do in the CRM. No row = nothing; the owner always may; a courier never.
CREATE TABLE IF NOT EXISTS crm_access (
  admin_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
  caps TEXT NOT NULL CHECK(json_valid(caps)),
  updated_by INTEGER REFERENCES admins(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Marketing consent: the text shown and an append-only journal; state = the latest row of a channel ----------
CREATE TABLE IF NOT EXISTS consent_texts (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  text_uz TEXT NOT NULL CHECK(length(text_uz)>=20),
  text_ru TEXT NOT NULL CHECK(length(text_ru)>=20),
  channels TEXT NOT NULL CHECK(json_valid(channels)),
  -- 1 = consents given to earlier versions no longer count; every customer is asked again.
  renew INTEGER NOT NULL DEFAULT 1 CHECK(renew IN (0,1)),
  source TEXT NOT NULL CHECK(source IN ('test','owner')),
  created_by INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS consent_texts_no_update BEFORE UPDATE ON consent_texts BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS consent_texts_no_delete BEFORE DELETE ON consent_texts BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TABLE IF NOT EXISTS marketing_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  type TEXT NOT NULL DEFAULT 'marketing' CHECK(type='marketing'),
  channel TEXT NOT NULL CHECK(channel IN ('push','sms','telegram','email')),
  granted INTEGER NOT NULL CHECK(granted IN (0,1)),
  text_version INTEGER REFERENCES consent_texts(version),
  source TEXT NOT NULL CHECK(source IN ('customer','staff','account_deleted')),
  admin_id INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Only the customer can agree, and only to a text; staff may record a refusal.
  CHECK(granted=0 OR (source='customer' AND text_version IS NOT NULL)),
  CHECK(source!='staff' OR admin_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_consents_customer ON marketing_consents(customer_id, channel, id);
CREATE TRIGGER IF NOT EXISTS consents_no_update BEFORE UPDATE ON marketing_consents BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS consents_no_delete BEFORE DELETE ON marketing_consents BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

-- Candidates of a campaign. Nothing is sent from here: no sender exists in Phase 09. 'cleared' = the consent was checked
-- again at the moment of hand-over.
CREATE TABLE IF NOT EXISTS marketing_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  channel TEXT NOT NULL CHECK(channel IN ('push','sms','telegram','email')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','cleared','blocked')),
  created_by INTEGER REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TEXT,
  UNIQUE(campaign, customer_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_marketing_queue_customer ON marketing_queue(customer_id, channel, status);
CREATE TRIGGER IF NOT EXISTS marketing_queue_consent BEFORE INSERT ON marketing_queue BEGIN
  SELECT CASE WHEN COALESCE((SELECT m.granted=1 AND m.text_version>=COALESCE((SELECT MAX(version) FROM consent_texts WHERE renew=1),0)
    FROM marketing_consents m WHERE m.customer_id=NEW.customer_id AND m.channel=NEW.channel ORDER BY m.id DESC LIMIT 1),0)=0
    THEN RAISE(ABORT, 'CONSENT_REQUIRED') END;
END;
CREATE TRIGGER IF NOT EXISTS marketing_queue_clear BEFORE UPDATE OF status ON marketing_queue WHEN NEW.status='cleared' BEGIN
  SELECT CASE WHEN OLD.status!='queued' OR COALESCE((SELECT m.granted=1 AND m.text_version>=COALESCE((SELECT MAX(version) FROM consent_texts WHERE renew=1),0)
    FROM marketing_consents m WHERE m.customer_id=NEW.customer_id AND m.channel=NEW.channel ORDER BY m.id DESC LIMIT 1),0)=0
    THEN RAISE(ABORT, 'CONSENT_REQUIRED') END;
END;
-- A refusal reaches what is already waiting, in the same transaction.
CREATE TRIGGER IF NOT EXISTS consent_revoked AFTER INSERT ON marketing_consents WHEN NEW.granted=0 BEGIN
  UPDATE marketing_queue SET status='blocked',decided_at=CURRENT_TIMESTAMP WHERE customer_id=NEW.customer_id AND channel=NEW.channel AND status='queued';
END;

-- ---------- Work with customers ----------
CREATE TABLE IF NOT EXISTS crm_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  body TEXT NOT NULL CHECK(length(body)<=500),
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  erased_at TEXT,
  erased_by INTEGER REFERENCES admins(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_notes_customer ON crm_notes(customer_id, id);
-- A note is never rewritten; it can only be erased.
CREATE TRIGGER IF NOT EXISTS crm_notes_erase_only BEFORE UPDATE ON crm_notes WHEN NEW.body!='' OR NEW.customer_id!=OLD.customer_id OR NEW.admin_id!=OLD.admin_id BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TABLE IF NOT EXISTS crm_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- A guest order has no customer: the case then belongs to the order only.
  customer_id INTEGER REFERENCES customers(id),
  order_id INTEGER REFERENCES orders(id),
  kind TEXT NOT NULL CHECK(kind IN ('question','complaint','return','other')),
  subject TEXT NOT NULL CHECK(length(subject)<=120),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','closed')),
  assigned_to INTEGER REFERENCES admins(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at TEXT,
  CHECK(customer_id IS NOT NULL OR order_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_crm_cases_status ON crm_cases(status, id);
CREATE INDEX IF NOT EXISTS idx_crm_cases_customer ON crm_cases(customer_id, id);
CREATE TABLE IF NOT EXISTS crm_case_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES crm_cases(id),
  body TEXT NOT NULL DEFAULT '' CHECK(length(body)<=1000),
  status TEXT,
  assigned_to INTEGER REFERENCES admins(id),
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_crm_case_events ON crm_case_events(case_id, id);
CREATE TRIGGER IF NOT EXISTS crm_case_events_erase_only BEFORE UPDATE ON crm_case_events WHEN NEW.body!='' OR NEW.case_id!=OLD.case_id OR NEW.admin_id!=OLD.admin_id OR NEW.status IS NOT OLD.status OR NEW.assigned_to IS NOT OLD.assigned_to BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS crm_case_events_no_delete BEFORE DELETE ON crm_case_events BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;

-- ---------- Account deletion (whichever Worker version handles it) ----------
-- The login identity is blanked by the existing DELETE /auth/me. Free text staff wrote about the person goes with it, and
-- every open consent is withdrawn. Orders, points and the dates of cases stay, linked to the anonymous row.
CREATE TRIGGER IF NOT EXISTS crm_customer_deleted AFTER UPDATE ON customers
WHEN NEW.name='' AND NEW.phone IS NULL AND NEW.email IS NULL AND NEW.telegram_id IS NULL AND NEW.password_hash IS NULL
  AND (OLD.name!='' OR OLD.phone IS NOT NULL OR OLD.email IS NOT NULL OR OLD.telegram_id IS NOT NULL) BEGIN
  UPDATE crm_notes SET body='',erased_at=CURRENT_TIMESTAMP WHERE customer_id=NEW.id AND body!='';
  UPDATE crm_cases SET subject='' WHERE customer_id=NEW.id AND subject!='';
  UPDATE crm_case_events SET body='' WHERE body!='' AND case_id IN (SELECT id FROM crm_cases WHERE customer_id=NEW.id);
  INSERT INTO marketing_consents(customer_id,channel,granted,text_version,source)
    SELECT m.customer_id,m.channel,0,m.text_version,'account_deleted' FROM marketing_consents m
    WHERE m.customer_id=NEW.id AND m.granted=1 AND m.id=(SELECT MAX(x.id) FROM marketing_consents x WHERE x.customer_id=m.customer_id AND x.channel=m.channel);
END;

-- Guest orders with a customer's verified phone are counted on the profile (never merged into it).
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
