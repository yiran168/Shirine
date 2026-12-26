// Additive statements also run from schema.sql during deployment.
export const workbenchSchema = [
  `CREATE TABLE IF NOT EXISTS workbench_rules (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL CHECK(mode IN ('confirm','review','full')),
  comments INTEGER NOT NULL, articles INTEGER NOT NULL, members INTEGER NOT NULL,
  threshold INTEGER NOT NULL CHECK(threshold BETWEEN 80 AND 100),
  daily_limit INTEGER NOT NULL CHECK(daily_limit BETWEEN 1 AND 500),
  endpoint TEXT NOT NULL, model TEXT NOT NULL,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS workbench_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_key TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  operator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK(kind IN ('article','moment','member','comment','queue')),
  target_id INTEGER, automatic INTEGER NOT NULL DEFAULT 0,
  action TEXT NOT NULL DEFAULT 'none', amount INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT 'none', confidence INTEGER,
  state TEXT NOT NULL DEFAULT 'running', stamp TEXT, receipt TEXT, payload TEXT NOT NULL DEFAULT '',
  prepared_at INTEGER, effect TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), finished_at INTEGER
)`,
  `CREATE INDEX IF NOT EXISTS workbench_date_idx ON workbench_jobs(created_at)`,
  `CREATE INDEX IF NOT EXISTS workbench_state_idx ON workbench_jobs(state,id)`,
  `CREATE INDEX IF NOT EXISTS workbench_target_idx ON workbench_jobs(kind,target_id)`,
  `CREATE TABLE IF NOT EXISTS workbench_trash (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL, parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE CASCADE,
  content TEXT NOT NULL, images TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS workbench_trash_expiry ON workbench_trash(expires_at)`,
  `CREATE TABLE IF NOT EXISTS workbench_undo (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  moment_id INTEGER UNIQUE REFERENCES moments(id) ON DELETE CASCADE,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  previous_value INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL,
  CHECK((post_id IS NOT NULL)+(moment_id IS NOT NULL)+(user_id IS NOT NULL)=1)
)`,
  `CREATE INDEX IF NOT EXISTS workbench_undo_expiry ON workbench_undo(expires_at)`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_post
AFTER UPDATE ON posts BEGIN
  DELETE FROM workbench_undo WHERE post_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_moment
AFTER UPDATE ON moments BEGIN
  DELETE FROM workbench_undo WHERE moment_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_member
AFTER UPDATE OF role,status,session_version,points ON users BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.id;
END`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_mute
AFTER INSERT ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=NEW.user_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_mute_change
AFTER UPDATE ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.user_id OR user_id=NEW.user_id;
END`,
  `CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_unmute
AFTER DELETE ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.user_id;
END`,
  `CREATE TABLE IF NOT EXISTS workbench_reversals (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  operator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
] as const;
