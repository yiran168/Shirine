// Used by the runtime initializer; schema.sql carries the same additive migration for deployment.
export const discussionSchema = [
  `CREATE TABLE IF NOT EXISTS discussion_threads (
    key TEXT PRIMARY KEY, policy TEXT NOT NULL DEFAULT 'public' CHECK(policy IN ('public','login_required','off')),
    post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
    moment_id INTEGER UNIQUE REFERENCES moments(id) ON DELETE CASCADE,
    album_id INTEGER UNIQUE REFERENCES albums(id) ON DELETE CASCADE,
    CHECK ((post_id IS NOT NULL)+(moment_id IS NOT NULL)+(album_id IS NOT NULL)=1)
  )`,
  `CREATE TABLE IF NOT EXISTS discussion_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, guest_name TEXT NOT NULL DEFAULT '',
    parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE SET NULL,
    content TEXT NOT NULL, images TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE INDEX IF NOT EXISTS discussion_comments_thread_idx ON discussion_comments(thread_key,pinned,created_at)`,
  `CREATE TABLE IF NOT EXISTS discussion_likes (
    comment_id INTEGER NOT NULL REFERENCES discussion_comments(id) ON DELETE CASCADE,
    actor TEXT NOT NULL, PRIMARY KEY(comment_id,actor)
  )`,
  `CREATE TABLE IF NOT EXISTS discussion_reactions (
    thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    actor TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(thread_key,actor)
  )`,
  `CREATE TABLE IF NOT EXISTS content_reads (
    target TEXT NOT NULL, day INTEGER NOT NULL, total INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(target,day)
  )`,
  `CREATE INDEX IF NOT EXISTS content_reads_day_idx ON content_reads(day)`,
  `CREATE INDEX IF NOT EXISTS discussion_comments_date_idx ON discussion_comments(created_at,thread_key) WHERE deleted=0`,
  `CREATE INDEX IF NOT EXISTS discussion_response_idx ON discussion_comments(parent_id,thread_key) WHERE deleted=0`,
  `CREATE INDEX IF NOT EXISTS discussion_reaction_date_idx ON discussion_reactions(created_at)`,
  `CREATE INDEX IF NOT EXISTS discussion_visible_idx ON discussion_comments(thread_key,deleted)`,
  `CREATE INDEX IF NOT EXISTS discussion_user_idx ON discussion_comments(user_id,deleted,id)`,
];
