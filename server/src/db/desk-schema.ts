// Additive schema shared by upgrades and fresh installations.
export const deskSchema = [
  `CREATE TABLE IF NOT EXISTS desk_drafts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, target_id INTEGER NOT NULL,
  revision TEXT NOT NULL, payload TEXT NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY(user_id,kind,target_id)
)`,
  `CREATE INDEX IF NOT EXISTS desk_draft_expiration ON desk_drafts(updated)`,
  `CREATE TABLE IF NOT EXISTS desk_jobs (
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, action TEXT NOT NULL, due INTEGER NOT NULL,
  actor INTEGER REFERENCES users(id) ON DELETE SET NULL, state TEXT NOT NULL DEFAULT 'scheduled',
  source_version INTEGER NOT NULL, PRIMARY KEY(kind,target_id,action)
)`,
  `CREATE INDEX IF NOT EXISTS desk_due ON desk_jobs(state,due)`,
  `CREATE TABLE IF NOT EXISTS desk_scans (
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, issues TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(kind,target_id)
)`,
  `CREATE TABLE IF NOT EXISTS desk_library (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL,
  UNIQUE(actor,kind,name)
)`,
] as const;
