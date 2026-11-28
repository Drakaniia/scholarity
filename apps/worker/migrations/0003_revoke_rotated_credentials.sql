CREATE TRIGGER revoke_refresh_on_credential_rotation
AFTER UPDATE OF session_version ON users
WHEN OLD.session_version <> NEW.session_version
BEGIN
  UPDATE refresh_tokens
  SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE user_id = NEW.id AND revoked_at IS NULL;
END;
