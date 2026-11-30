"""Synthetic SQLite compatibility check; never reads a production database."""
import sqlite3
from pathlib import Path

db = sqlite3.connect(':memory:')
root = Path(__file__).resolve().parents[2]
for migration in sorted((root/'apps/api/migrations').glob('000*.sql')):
    db.executescript(migration.read_text())
db.execute("INSERT INTO admins(email,password_hash,role) VALUES('migration@example.invalid','synthetic-only','owner')")
db.execute("INSERT INTO orders(order_number,access_hash,customer_name,phone,address,total) VALUES('RC-SYNTHETIC','synthetic-access','Synthetic','+998900000124','Local fixture',30000)")
db.execute("INSERT INTO payments(order_id,amount,method,recorded_by) VALUES(1,10000,'cash',1)")
db.execute("INSERT INTO push_tokens(token,platform,audience,principal_id) VALUES('synthetic-old-device','android','staff',1)")
tables = ['orders','payments','admins','settings']
before = {t: db.execute(f'SELECT * FROM {t}').fetchall() for t in tables}
db.commit()
db.executescript((root/'apps/api/migrations/0010_realtime_push_reads.sql').read_text())
for table in tables:
    assert db.execute(f'SELECT * FROM {table}').fetchall() == before[table], table
    print('PASS 0010 preserves existing synthetic '+table+' rows')
assert db.execute('SELECT session_hash FROM push_tokens').fetchone() == (None,)
print('PASS legacy token retained with nullable session binding (must re-register)')
# Old 1.2.3-style column-list writes remain valid after 0010.
db.execute("INSERT INTO push_tokens(token,platform,audience,principal_id) VALUES('synthetic-old-client','android','staff',1)")
db.execute("INSERT INTO payments(order_id,amount,method,recorded_by) VALUES(1,20000,'cash',1)")
assert db.execute('SELECT SUM(amount) FROM payments WHERE order_id=1').fetchone()[0] == 30000
assert db.execute('SELECT payment_status FROM orders WHERE id=1').fetchone()[0] == 'pending'
print('PASS old column-list writes remain valid; no automatic paid backfill')
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
print('PASS foreign keys and SQLite integrity after upgrade')
print('7 PASS / 0 FAIL (synthetic SQLite; local D1 separately covered by server suites)')
