// Additive migration, also shipped in schema.sql for first installs and deployment.
// The schema parity test checks the complete fragment, including trigger bodies.
import { upgradeToolsSchema } from "./upgrade-tools-schema";
export const editionSchema = [
  `CREATE TABLE IF NOT EXISTS content_trash (
  kind TEXT NOT NULL CHECK(kind IN ('post','moment','album','page')),
  target_id INTEGER NOT NULL, actor INTEGER REFERENCES users(id) ON DELETE SET NULL,
  removed_at INTEGER NOT NULL DEFAULT (unixepoch()), version TEXT NOT NULL,
  was_public INTEGER NOT NULL DEFAULT 0 CHECK(was_public IN (0,1)),
  PRIMARY KEY(kind,target_id)
)`,
  `CREATE INDEX IF NOT EXISTS trash_age ON content_trash(removed_at)`,
  `CREATE TABLE IF NOT EXISTS publication_schedule (
  kind TEXT NOT NULL CHECK(kind IN ('post','moment')), target_id INTEGER NOT NULL,
  actor INTEGER REFERENCES users(id) ON DELETE SET NULL,
  due_at INTEGER NOT NULL, version TEXT NOT NULL, issue TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(kind,target_id)
)`,
  `CREATE INDEX IF NOT EXISTS publication_due ON publication_schedule(issue,due_at)`,
  `CREATE TABLE IF NOT EXISTS post_redirects (
  path TEXT PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE
)`,
  `CREATE INDEX IF NOT EXISTS redirects_owner ON post_redirects(post_id)`,
  `CREATE TRIGGER IF NOT EXISTS remember_post_slug AFTER UPDATE OF slug ON posts
WHEN OLD.slug IS NOT NEW.slug AND trim(OLD.slug)!='' BEGIN
  INSERT INTO post_redirects(path,post_id) VALUES(OLD.slug,NEW.id)
    ON CONFLICT(path) DO UPDATE SET post_id=excluded.post_id;
  DELETE FROM post_redirects WHERE path=NEW.slug;
END`,
  `CREATE TABLE IF NOT EXISTS change_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, action TEXT NOT NULL, changes_json TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS journal_age ON change_journal(created_at)`,
  `CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL UNIQUE, summary TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()), version TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS series_posts (
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, PRIMARY KEY(series_id,position)
)`,
  `CREATE TABLE IF NOT EXISTS reader_saves (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('post','album','moment')), target_id INTEGER NOT NULL,
  folder TEXT NOT NULL DEFAULT '', saved_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(user_id,kind,target_id)
)`,
  `CREATE INDEX IF NOT EXISTS saves_time ON reader_saves(user_id,saved_at)`,
  `CREATE TABLE IF NOT EXISTS reading_positions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  percent INTEGER NOT NULL, updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(user_id,post_id)
)`,
  `CREATE TABLE IF NOT EXISTS reader_follows (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('post','series','posts','moments')),
  target_id INTEGER NOT NULL, since_id INTEGER NOT NULL, seen_id INTEGER NOT NULL,
  PRIMARY KEY(user_id,kind,target_id)
)`,
  `CREATE TABLE IF NOT EXISTS publication_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, target_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), UNIQUE(kind,target_id)
)`,
  `CREATE TRIGGER IF NOT EXISTS series_cleanup AFTER DELETE ON series BEGIN
  DELETE FROM reader_follows WHERE kind='series' AND target_id=OLD.id;
END`,
  `CREATE TABLE IF NOT EXISTS site_incidents (
  category TEXT PRIMARY KEY, last_at INTEGER NOT NULL, count INTEGER NOT NULL,
  sent_at INTEGER NOT NULL DEFAULT 0, delivery TEXT NOT NULL DEFAULT ''
)`,
  `CREATE INDEX IF NOT EXISTS account_receipts_post ON post_unlocks(user_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS account_receipts_album ON album_unlocks(user_id,created_at)`,
  `CREATE TRIGGER IF NOT EXISTS freeze_removed_post BEFORE UPDATE OF draft,content,updated_at ON posts
WHEN EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=OLD.id) BEGIN
  SELECT RAISE(ABORT,'content in trash');
END`,
  `CREATE TRIGGER IF NOT EXISTS forget_post AFTER DELETE ON posts BEGIN
  DELETE FROM content_trash WHERE kind='post' AND target_id=OLD.id;
  DELETE FROM reader_saves WHERE kind='post' AND target_id=OLD.id;
  DELETE FROM publication_schedule WHERE kind='post' AND target_id=OLD.id;
  DELETE FROM publication_events WHERE kind='post' AND target_id=OLD.id;
  DELETE FROM reader_follows WHERE kind='post' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS post_schedule_guard AFTER UPDATE ON posts BEGIN
  DELETE FROM publication_schedule WHERE kind='post' AND target_id=NEW.id AND NEW.draft=0;
  UPDATE publication_schedule SET issue='changed' WHERE kind='post' AND target_id=NEW.id AND NEW.draft=1;
END`,
  `CREATE TRIGGER IF NOT EXISTS post_first_publication AFTER INSERT ON posts WHEN NEW.draft=0 BEGIN
  INSERT INTO publication_events(kind,target_id) VALUES('post',NEW.id)
    ON CONFLICT(kind,target_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at;
END`,
  `CREATE TRIGGER IF NOT EXISTS post_publication_change AFTER UPDATE ON posts
WHEN NEW.draft=0 AND (OLD.draft!=0 OR OLD.content IS NOT NEW.content OR OLD.title IS NOT NEW.title) BEGIN
  INSERT INTO publication_events(kind,target_id) VALUES('post',NEW.id)
    ON CONFLICT(kind,target_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at;
END`,
  `CREATE TRIGGER IF NOT EXISTS freeze_removed_moment BEFORE UPDATE OF draft,content,updated_at ON moments
WHEN EXISTS(SELECT 1 FROM content_trash WHERE kind='moment' AND target_id=OLD.id) BEGIN
  SELECT RAISE(ABORT,'content in trash');
END`,
  `CREATE TRIGGER IF NOT EXISTS forget_moment AFTER DELETE ON moments BEGIN
  DELETE FROM content_trash WHERE kind='moment' AND target_id=OLD.id;
  DELETE FROM reader_saves WHERE kind='moment' AND target_id=OLD.id;
  DELETE FROM publication_schedule WHERE kind='moment' AND target_id=OLD.id;
  DELETE FROM publication_events WHERE kind='moment' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_schedule_guard AFTER UPDATE ON moments BEGIN
  DELETE FROM publication_schedule WHERE kind='moment' AND target_id=NEW.id AND NEW.draft=0;
  UPDATE publication_schedule SET issue='changed' WHERE kind='moment' AND target_id=NEW.id AND NEW.draft=1;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_first_publication AFTER INSERT ON moments WHEN NEW.draft=0 BEGIN
  INSERT INTO publication_events(kind,target_id) VALUES('moment',NEW.id)
    ON CONFLICT(kind,target_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_publication_change AFTER UPDATE ON moments
WHEN NEW.draft=0 AND (OLD.draft!=0 OR OLD.content IS NOT NEW.content OR OLD.images IS NOT NEW.images) BEGIN
  INSERT INTO publication_events(kind,target_id) VALUES('moment',NEW.id)
    ON CONFLICT(kind,target_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_video_publication AFTER UPDATE OF video ON moments
WHEN NEW.draft=0 AND OLD.draft=0 AND OLD.content IS NEW.content AND OLD.images IS NEW.images
  AND coalesce(nullif(OLD.video,''),'[]') IS NOT coalesce(nullif(NEW.video,''),'[]') BEGIN
  INSERT INTO publication_events(kind,target_id) VALUES('moment',NEW.id)
    ON CONFLICT(kind,target_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at;
END`,
  `CREATE TRIGGER IF NOT EXISTS freeze_removed_album BEFORE UPDATE OF draft,cover,updated_at ON albums
WHEN EXISTS(SELECT 1 FROM content_trash WHERE kind='album' AND target_id=OLD.id) BEGIN
  SELECT RAISE(ABORT,'content in trash');
END`,
  `CREATE TRIGGER IF NOT EXISTS forget_album AFTER DELETE ON albums BEGIN
  DELETE FROM content_trash WHERE kind='album' AND target_id=OLD.id;
  DELETE FROM reader_saves WHERE kind='album' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS freeze_removed_page BEFORE UPDATE OF draft,content,updated_at ON pages
WHEN EXISTS(SELECT 1 FROM content_trash WHERE kind='page' AND target_id=OLD.id) BEGIN
  SELECT RAISE(ABORT,'content in trash');
END`,
  `CREATE TRIGGER IF NOT EXISTS forget_page AFTER DELETE ON pages BEGIN
  DELETE FROM content_trash WHERE kind='page' AND target_id=OLD.id;
END`,
  `CREATE TABLE IF NOT EXISTS incident_mail (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
)`,
  `CREATE TRIGGER IF NOT EXISTS disable_manager_mail AFTER UPDATE OF role,status,workspace_access,email ON users BEGIN
  DELETE FROM incident_mail WHERE user_id=NEW.id AND
    (NEW.email IS NOT OLD.email OR NEW.status!='active' OR NEW.role='user' OR (NEW.role='admin' AND NEW.workspace_access!='manage'));
END`,
  `CREATE TABLE IF NOT EXISTS upload_sessions (
  id TEXT PRIMARY KEY, actor INTEGER NOT NULL, bucket TEXT NOT NULL, ticket TEXT NOT NULL,
  manifest TEXT NOT NULL, received INTEGER NOT NULL DEFAULT 0, staged INTEGER NOT NULL DEFAULT 0,
  lease TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0, receipt TEXT,
  expires_at INTEGER NOT NULL, UNIQUE(actor,bucket,ticket)
)`,
  `CREATE INDEX IF NOT EXISTS pending_uploads ON upload_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS draft_versions (
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, revision TEXT NOT NULL,
  PRIMARY KEY(kind,target_id)
)`,
  `CREATE TRIGGER IF NOT EXISTS post_draft_version AFTER UPDATE ON posts BEGIN
  INSERT INTO draft_versions(kind,target_id,revision) VALUES('post',NEW.id,lower(hex(randomblob(16))))
    ON CONFLICT(kind,target_id) DO UPDATE SET revision=excluded.revision;
END`,
  `CREATE TRIGGER IF NOT EXISTS post_forget_version AFTER DELETE ON posts BEGIN
  DELETE FROM draft_versions WHERE kind='post' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_draft_version AFTER UPDATE ON moments BEGIN
  INSERT INTO draft_versions(kind,target_id,revision) VALUES('moment',NEW.id,lower(hex(randomblob(16))))
    ON CONFLICT(kind,target_id) DO UPDATE SET revision=excluded.revision;
END`,
  `CREATE TRIGGER IF NOT EXISTS moment_forget_version AFTER DELETE ON moments BEGIN
  DELETE FROM draft_versions WHERE kind='moment' AND target_id=OLD.id;
END`,
  `CREATE INDEX IF NOT EXISTS article_name_match ON posts(substr(lower(trim(title)),1,96))`,
  `CREATE INDEX IF NOT EXISTS article_text_match ON posts(length(CAST(content AS BLOB)),substr(content,1,96))`,
  `CREATE TRIGGER IF NOT EXISTS remember_post_alias AFTER UPDATE OF alias ON posts
WHEN OLD.alias IS NOT NEW.alias AND trim(OLD.alias,' /')!='' BEGIN
  INSERT INTO post_redirects(path,post_id) VALUES(trim(OLD.alias,' /'),NEW.id)
    ON CONFLICT(path) DO UPDATE SET post_id=excluded.post_id;
  DELETE FROM post_redirects WHERE path=trim(NEW.alias,' /');
END`,
  `CREATE TRIGGER IF NOT EXISTS remember_post_permalink AFTER UPDATE OF permalink ON posts
WHEN OLD.permalink IS NOT NEW.permalink AND trim(OLD.permalink,' /')!='' BEGIN
  INSERT INTO post_redirects(path,post_id) VALUES(trim(OLD.permalink,' /'),NEW.id)
    ON CONFLICT(path) DO UPDATE SET post_id=excluded.post_id;
  DELETE FROM post_redirects WHERE path=trim(NEW.permalink,' /');
END`,
  `DELETE FROM post_public_text WHERE
  NOT EXISTS(SELECT 1 FROM system_configs WHERE key='migration_member_markers_20261227')
  AND instr(body,':::')>0 AND instr(lower(body),'login')>0`,
  `INSERT OR IGNORE INTO system_configs(key,value) VALUES('migration_member_markers_20261227','1')`,
  `CREATE TABLE IF NOT EXISTS recovered_public_drafts (
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, PRIMARY KEY(kind,target_id)
)`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_post_recovery_update AFTER UPDATE ON posts
WHEN NEW.draft=0 OR NEW.image IS NOT OLD.image OR NEW.content IS NOT OLD.content OR NEW.description IS NOT OLD.description OR NEW.password IS NOT OLD.password OR NEW.encrypted IS NOT OLD.encrypted OR NEW.permission_type IS NOT OLD.permission_type BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='post' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_post_recovery_delete AFTER DELETE ON posts BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='post' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_moment_recovery_update AFTER UPDATE ON moments
WHEN NEW.draft=0 OR NEW.content IS NOT OLD.content OR NEW.images IS NOT OLD.images OR NEW.video IS NOT OLD.video BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='moment' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_moment_recovery_delete AFTER DELETE ON moments BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='moment' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_page_recovery_update AFTER UPDATE ON pages
WHEN NEW.draft=0 OR NEW.content IS NOT OLD.content BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='page' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_page_recovery_delete AFTER DELETE ON pages BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='page' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_album_recovery_update AFTER UPDATE ON albums
WHEN NEW.draft=0 OR NEW.cover IS NOT OLD.cover OR NEW.hidden IS NOT OLD.hidden OR NEW.password IS NOT OLD.password OR NEW.encrypted IS NOT OLD.encrypted OR NEW.permission_type IS NOT OLD.permission_type BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='album' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_album_recovery_delete AFTER DELETE ON albums BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='album' AND target_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_photo_recovery_insert AFTER INSERT ON album_photos BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='album' AND target_id=NEW.album_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_photo_recovery_update AFTER UPDATE ON album_photos BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='album' AND target_id=NEW.album_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS invalidate_photo_recovery_delete AFTER DELETE ON album_photos BEGIN
  DELETE FROM recovered_public_drafts WHERE kind='album' AND target_id=OLD.album_id;
END`,
  ...upgradeToolsSchema,
];
