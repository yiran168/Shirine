// Additive schema shared by upgrades and fresh installations.
export const accountGuardSchema = [
  `CREATE TABLE IF NOT EXISTS login_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, jti TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
  via TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()), expires INTEGER NOT NULL,
  unfamiliar INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE INDEX IF NOT EXISTS login_devices_owner ON login_devices(user_id,version,created)`,
  `CREATE INDEX IF NOT EXISTS login_devices_expiry ON login_devices(expires)`,
  `CREATE TABLE IF NOT EXISTS sign_in_factors (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret TEXT NOT NULL,
  last_step INTEGER NOT NULL, credential TEXT, created INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS factor_challenges (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  purpose TEXT NOT NULL, value TEXT NOT NULL, expires INTEGER NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS factor_deadline ON factor_challenges(expires)`,
  `CREATE TABLE IF NOT EXISTS recovery_tokens (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL, PRIMARY KEY(user_id,token)
)`,
] as const;
