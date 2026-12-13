export const storageSchema = [`CREATE TABLE IF NOT EXISTS storage_media (
  key TEXT PRIMARY KEY, original_name TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '', uploaded TEXT NOT NULL
)`];
