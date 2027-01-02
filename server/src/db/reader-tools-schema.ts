// Additive schema shared by upgrades and fresh installations.
export const readerToolsSchema = [
  `CREATE TABLE IF NOT EXISTS reader_marks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, excerpt TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created INTEGER DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS mark_lookup ON reader_marks(user_id,post_id,kind)`,
  `CREATE TABLE IF NOT EXISTS reader_trail (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, target TEXT NOT NULL, visited INTEGER NOT NULL,
  PRIMARY KEY(user_id,target)
)`,
  `CREATE INDEX IF NOT EXISTS trail_recent ON reader_trail(user_id,visited DESC)`,
  `CREATE TABLE IF NOT EXISTS post_ballots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  question TEXT NOT NULL, choices TEXT NOT NULL, multiple INTEGER NOT NULL, members INTEGER NOT NULL, deadline INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS ballot_votes (
  ballot INTEGER NOT NULL REFERENCES post_ballots(id) ON DELETE CASCADE,
  voter TEXT NOT NULL, choices TEXT NOT NULL, PRIMARY KEY(ballot,voter)
)`,
  `CREATE TABLE IF NOT EXISTS release_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  version TEXT NOT NULL,summary TEXT NOT NULL,details TEXT NOT NULL,created INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS release_by_post ON release_notes(post_id,id)`,
] as const;
