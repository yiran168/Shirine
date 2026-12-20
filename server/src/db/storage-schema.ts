export const storageSchema = [`CREATE TABLE IF NOT EXISTS media_thumbnails (
  object_key TEXT PRIMARY KEY,
  preview_key TEXT NOT NULL UNIQUE,
  byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 262144)
)`,
  `CREATE TABLE IF NOT EXISTS media_names (
  object_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120)
)`, `CREATE TABLE IF NOT EXISTS storage_media (
  key TEXT PRIMARY KEY, original_name TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '', uploaded TEXT NOT NULL
)`];
