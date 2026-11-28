-- Keep files and their ledger in the same D1 transaction. The Worker puts the
-- metadata INSERT and the BLOB INSERT in one batch; remove files via media_files.
CREATE TABLE media_blobs (
  media_id TEXT NOT NULL PRIMARY KEY REFERENCES media_files(id) ON DELETE CASCADE,
  bytes BLOB NOT NULL CHECK (typeof(bytes) = 'blob' AND length(bytes) BETWEEN 1 AND 800000)
);

CREATE TABLE media_storage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  used_bytes INTEGER NOT NULL DEFAULT 0 CHECK (typeof(used_bytes) = 'integer' AND used_bytes BETWEEN 0 AND 450000000)
);
INSERT INTO media_storage (id) VALUES (1);

-- The Worker fills measured_at with a trusted primary D1 size observation and
-- accounts for concurrent reservations. NULL means admission is not initialized.
CREATE TABLE upload_headroom (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  observed_size INTEGER NOT NULL DEFAULT 0 CHECK (typeof(observed_size) = 'integer' AND observed_size >= 0),
  reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK (typeof(reserved_bytes) = 'integer' AND reserved_bytes >= 0),
  measured_at TEXT
);
INSERT INTO upload_headroom (id) VALUES (1);

CREATE TRIGGER media_blobs_validate_insert
BEFORE INSERT ON media_blobs
BEGIN
  SELECT RAISE(ABORT, 'upload_too_large') WHERE length(NEW.bytes) > 800000;
  SELECT RAISE(ABORT, 'upload_media_mismatch')
    WHERE typeof(NEW.bytes) <> 'blob' OR length(NEW.bytes) = 0
       OR NOT EXISTS (SELECT 1 FROM media_files WHERE id = NEW.media_id AND size_bytes = length(NEW.bytes));
  -- Prevent INSERT OR REPLACE from implicitly deleting a prior BLOB without
  -- invoking its delete trigger when SQLite recursive triggers are disabled.
  SELECT RAISE(ABORT, 'upload_media_exists')
    WHERE EXISTS (SELECT 1 FROM media_blobs WHERE media_id = NEW.media_id);
  SELECT RAISE(ABORT, 'upload_storage_full')
    WHERE NOT EXISTS (SELECT 1 FROM media_storage WHERE id = 1 AND used_bytes <= 450000000 - length(NEW.bytes));
END;

CREATE TRIGGER media_blobs_count_insert
AFTER INSERT ON media_blobs
BEGIN
  UPDATE media_storage SET used_bytes = used_bytes + length(NEW.bytes) WHERE id = 1;
END;

CREATE TRIGGER media_blobs_count_delete
AFTER DELETE ON media_blobs
BEGIN
  UPDATE media_storage SET used_bytes = used_bytes - length(OLD.bytes) WHERE id = 1;
END;

-- No existing API overwrites uploaded files: use a new upload instead.
CREATE TRIGGER media_blobs_immutable
BEFORE UPDATE ON media_blobs
BEGIN
  SELECT RAISE(ABORT, 'upload_media_immutable');
END;

CREATE TRIGGER media_files_pin_blob_size
BEFORE UPDATE OF size_bytes ON media_files
WHEN NEW.size_bytes <> OLD.size_bytes AND EXISTS (SELECT 1 FROM media_blobs WHERE media_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'upload_media_mismatch');
END;
