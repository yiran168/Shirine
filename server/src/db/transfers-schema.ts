// Additive schema shared by upgrades and fresh installations.
export const transfersSchema = [
  `CREATE TABLE IF NOT EXISTS media_transfers (
 source TEXT PRIMARY KEY, destination TEXT UNIQUE NOT NULL, state TEXT NOT NULL,
 bytes INTEGER NOT NULL, checksum TEXT NOT NULL, actor INTEGER REFERENCES users(id) ON DELETE SET NULL,
 updated INTEGER NOT NULL DEFAULT(unixepoch())
)`,
  `CREATE TABLE IF NOT EXISTS cloud_usage (
 day TEXT PRIMARY KEY, payload TEXT NOT NULL, captured INTEGER NOT NULL DEFAULT(unixepoch())
)`,
] as const;
