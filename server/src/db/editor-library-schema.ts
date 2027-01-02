// Additive schema shared by upgrades and fresh installations.
export const editorLibrarySchema = [
  `CREATE TABLE IF NOT EXISTS draft_invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE,
  secret TEXT NOT NULL, salt TEXT NOT NULL, remaining INTEGER NOT NULL, expires INTEGER NOT NULL,
  fingerprint TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS invitation_deadline ON draft_invitations(expires)`,
] as const;
