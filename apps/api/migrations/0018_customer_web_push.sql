-- Web Push of the customer site (flag customer_web_push): one row = one browser, tied to the sign-in that registered it.
-- A table of its own: the Admin PWA and the Android devices live in push_tokens and are not touched; older code does not know this table.
-- Whatever ends the sign-in (sign-out, a new password, a deleted account) removes the browser with it.
CREATE TABLE IF NOT EXISTS customer_web_push (
  token TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL REFERENCES customer_sessions(token_hash) ON DELETE CASCADE,
  failures INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_customer_web_push_customer ON customer_web_push(customer_id, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_customer_web_push_session ON customer_web_push(session_hash);
