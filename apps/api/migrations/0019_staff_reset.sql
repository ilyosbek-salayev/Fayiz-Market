CREATE TABLE staff_reset (
  staff_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
  issuer INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  digest TEXT NOT NULL UNIQUE,
  expires TEXT NOT NULL
);
CREATE TRIGGER staff_reset_issue AFTER INSERT ON staff_reset BEGIN
  INSERT INTO audit_log(admin_id,action,target) VALUES(NEW.issuer,'staff.reset_started','admin:' || NEW.staff_id);
END;
CREATE TRIGGER staff_access_changed AFTER UPDATE OF role,active,password_hash ON admins
WHEN OLD.role<>NEW.role OR OLD.active<>NEW.active OR OLD.password_hash<>NEW.password_hash
BEGIN
  DELETE FROM admin_login_challenges WHERE admin_id=NEW.id;
  DELETE FROM push_tokens WHERE session_hash IN (SELECT token_hash FROM sessions WHERE admin_id=NEW.id)
    AND (OLD.role<>NEW.role OR OLD.active<>NEW.active OR EXISTS(SELECT 1 FROM staff_reset WHERE staff_id=NEW.id));
  DELETE FROM sessions WHERE admin_id=NEW.id AND (OLD.role<>NEW.role OR OLD.active<>NEW.active OR EXISTS(SELECT 1 FROM staff_reset WHERE staff_id=NEW.id));
  DELETE FROM login_attempts WHERE email=NEW.email;
  DELETE FROM staff_reset WHERE staff_id=NEW.id OR issuer=NEW.id;
END;
