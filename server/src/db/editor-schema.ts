// Keep these additive statements in sync with schema.sql for existing deployments.
export const editorSchema = [
  `CREATE TABLE IF NOT EXISTS post_public_text (
    post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
    body TEXT NOT NULL
  )`,
  `CREATE TRIGGER IF NOT EXISTS clear_post_public_text
    AFTER UPDATE OF content, draft, permission_type, encrypted, password ON posts
    BEGIN DELETE FROM post_public_text WHERE post_id = OLD.id; END`,
  `CREATE TABLE IF NOT EXISTS post_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    title TEXT NOT NULL, content TEXT NOT NULL, description TEXT NOT NULL,
    category TEXT NOT NULL, tags TEXT NOT NULL, image TEXT NOT NULL, cover_focus TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE INDEX IF NOT EXISTS post_revisions_post_idx ON post_revisions(post_id, id)`,
  `CREATE TABLE IF NOT EXISTS editor_drafts (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slot TEXT NOT NULL, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    moment_id INTEGER REFERENCES moments(id) ON DELETE CASCADE,
    version TEXT NOT NULL, document TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY(user_id, slot)
  )`,
  `CREATE INDEX IF NOT EXISTS editor_drafts_age_idx ON editor_drafts(updated_at)`,
  `CREATE TABLE IF NOT EXISTS post_reviews (
    post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewer_id INTEGER,
    document TEXT NOT NULL, base_token TEXT NOT NULL, version TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','returned')),
    note TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
];
