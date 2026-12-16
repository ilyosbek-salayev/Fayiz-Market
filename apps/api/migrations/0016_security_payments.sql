-- V2.0 Phase 13: one-time codes, staff two-step sign-in and sessions, payment mode and payments that need a person to look.
-- Additive only: no existing table is rebuilt and no existing row changes meaning. The previous Worker version keeps running on
-- this schema: it does not read the new tables, and its rows get the defaults below.

-- ---------- One-time codes ----------
-- A new code ends every earlier one of the same number and purpose, whichever Worker version issued it. Codes are useless after
-- five minutes; the rows (with the phone number) are removed after a day.
CREATE TRIGGER IF NOT EXISTS otp_codes_newest AFTER INSERT ON otp_codes BEGIN
  UPDATE otp_codes SET consumed_at=CURRENT_TIMESTAMP WHERE phone=NEW.phone AND purpose=NEW.purpose AND id<NEW.id AND consumed_at IS NULL;
  DELETE FROM otp_codes WHERE id IN (SELECT id FROM otp_codes WHERE expires_at<datetime('now','-1 day') ORDER BY id LIMIT 20);
END;
CREATE TRIGGER IF NOT EXISTS email_codes_newest AFTER INSERT ON email_codes BEGIN
  UPDATE email_codes SET consumed_at=CURRENT_TIMESTAMP WHERE email=NEW.email AND purpose=NEW.purpose AND id<NEW.id AND consumed_at IS NULL;
  DELETE FROM email_codes WHERE id IN (SELECT id FROM email_codes WHERE expires_at<datetime('now','-1 day') ORDER BY id LIMIT 20);
END;

-- ---------- Staff sessions and two-step sign-in (flag `admin_2fa`) ----------
ALTER TABLE sessions ADD COLUMN created_at TEXT;
-- A short label made from the browser's name («Android ilova», «Chrome · Mac»); no IP address, no full user agent.
ALTER TABLE sessions ADD COLUMN device TEXT NOT NULL DEFAULT '';
-- When this person last proved who they are in this session: sensitive actions ask again after a while.
ALTER TABLE sessions ADD COLUMN verified_at TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_admin ON sessions(admin_id);
CREATE TABLE IF NOT EXISTS admin_mfa (
  admin_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
  -- TOTP secret sealed with INTEGRATIONS_MASTER_KEY (secrets.ts), bound to this account.
  ciphertext TEXT NOT NULL, iv TEXT NOT NULL, key_id TEXT NOT NULL,
  -- NULL = started, not confirmed with a code yet: sign-in is unchanged.
  enabled_at TEXT,
  last_step INTEGER NOT NULL DEFAULT -1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS admin_recovery_codes (
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY(admin_id, code_hash)
) WITHOUT ROWID;
-- The password was right, the second step is still missing. Five minutes, five attempts, one use.
CREATE TABLE IF NOT EXISTS admin_login_challenges (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
);

-- ---------- Payments ----------
-- 'test' = the provider's sandbox: never counted as money. 'unknown' = written by a version that did not record it.
ALTER TABLE payment_transactions ADD COLUMN mode TEXT NOT NULL DEFAULT 'unknown' CHECK(mode IN ('live','test','unknown'));
-- Cases the system must not decide alone. Nothing here moves money; the owner closes a case with a note.
CREATE TABLE IF NOT EXISTS payment_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  txn_id INTEGER REFERENCES payment_transactions(id),
  kind TEXT NOT NULL CHECK(kind IN ('confirm_refused','amount_mismatch','refunded_open_order')),
  event_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT,
  resolved_by INTEGER REFERENCES admins(id),
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_payment_reviews_open ON payment_reviews(resolved_at, id);
CREATE TRIGGER IF NOT EXISTS payment_reviews_no_delete BEFORE DELETE ON payment_reviews BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY'); END;
