export const upgradeToolsSchema = [
  `CREATE TABLE IF NOT EXISTS reader_baselines (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
 body TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(user_id,post_id)
)`,
  `CREATE INDEX IF NOT EXISTS baseline_article ON reader_baselines(post_id)`,
  `CREATE TRIGGER IF NOT EXISTS clear_private_baselines AFTER UPDATE OF draft,permission_type,encrypted,password,content ON posts
 WHEN NEW.draft!=0 OR NEW.permission_type!='public' OR NEW.encrypted!=0 OR coalesce(NEW.password,'')!=''
 OR instr(NEW.content,':::')>0 OR instr(NEW.content,'{{shirine:')>0 BEGIN
 DELETE FROM reader_baselines WHERE post_id=NEW.id;
END`,
  `CREATE TABLE IF NOT EXISTS studio_usage (
 spend_id INTEGER PRIMARY KEY REFERENCES studio_spend(id) ON DELETE CASCADE,
 input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, usd_micros INTEGER
)`,
  `CREATE TABLE IF NOT EXISTS album_audits (
 album_id INTEGER PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE, version INTEGER NOT NULL,
 cursor INTEGER NOT NULL, scanned INTEGER NOT NULL, issues TEXT NOT NULL
)`,
  `CREATE TRIGGER IF NOT EXISTS audit_photos_insert AFTER INSERT ON album_photos BEGIN
 DELETE FROM album_audits WHERE album_id=NEW.album_id;
 DELETE FROM desk_scans WHERE kind='album' AND target_id=NEW.album_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS audit_photos_update AFTER UPDATE ON album_photos BEGIN
 DELETE FROM album_audits WHERE album_id=NEW.album_id;
 DELETE FROM desk_scans WHERE kind='album' AND target_id=NEW.album_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS audit_photos_delete AFTER DELETE ON album_photos BEGIN
 DELETE FROM album_audits WHERE album_id=OLD.album_id;
 DELETE FROM desk_scans WHERE kind='album' AND target_id=OLD.album_id;
END`,
  `CREATE TABLE IF NOT EXISTS device_notice_reads (
 device_id INTEGER PRIMARY KEY REFERENCES login_devices(id) ON DELETE CASCADE,
 seen INTEGER NOT NULL DEFAULT(unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS transfer_steps (
 source TEXT PRIMARY KEY REFERENCES media_transfers(source) ON DELETE CASCADE,
 lease TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0, progress INTEGER NOT NULL DEFAULT 0,
 checkpoint TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS friend_checks (
 friend_id INTEGER PRIMARY KEY REFERENCES friends(id) ON DELETE CASCADE, version INTEGER NOT NULL,
 checked INTEGER NOT NULL DEFAULT(unixepoch()), page TEXT NOT NULL, picture TEXT NOT NULL,
 title TEXT NOT NULL, changed INTEGER NOT NULL
)`,
] as const;
