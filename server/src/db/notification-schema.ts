export const notificationSchema = [
  `CREATE TABLE IF NOT EXISTS discussion_reads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id INTEGER NOT NULL REFERENCES discussion_comments(id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id,comment_id)
)`,
  `CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  replies INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  friends INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS notification_receipts (
  event TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS notification_date_idx ON notification_receipts(created_at)`,
  `CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL UNIQUE REFERENCES notification_receipts(event) ON DELETE CASCADE,
  kind TEXT NOT NULL, channel TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  destination TEXT NOT NULL, result TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 1,
  test INTEGER NOT NULL DEFAULT 0, previous INTEGER UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS notification_result_idx ON notification_deliveries(result,id)`,
] as const;
