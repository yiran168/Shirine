export const securitySchema = [
  `CREATE TABLE IF NOT EXISTS verified_emails (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  verified_at INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS account_challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_version INTEGER NOT NULL,
  recipient_hash TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  issued INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
)`,
  `CREATE INDEX IF NOT EXISTS account_challenges_expiry ON account_challenges(expires_at)`,
  `CREATE INDEX IF NOT EXISTS account_challenges_owner ON account_challenges(user_id,purpose)`,
] as const;
