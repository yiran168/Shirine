// Keep these additive statements in sync with schema.sql for existing deployments.
export const inboxSchema = [
  `CREATE TABLE IF NOT EXISTS discussion_review (
    id INTEGER PRIMARY KEY CHECK (id=1),
    mode TEXT NOT NULL CHECK (mode IN ('direct','guests','all'))
  )`,
  `CREATE TABLE IF NOT EXISTS discussion_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    guest_name TEXT NOT NULL DEFAULT '',
    parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE CASCADE,
    content TEXT NOT NULL, images TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE INDEX IF NOT EXISTS discussion_queue_thread_idx ON discussion_queue(thread_key,id)`,
  `CREATE TABLE IF NOT EXISTS discussion_handled (
    comment_id INTEGER PRIMARY KEY REFERENCES discussion_comments(id) ON DELETE CASCADE,
    handled_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS discussion_mutes (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    until_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS discussion_reply_idx ON discussion_comments(parent_id,deleted,user_id)`,
];
