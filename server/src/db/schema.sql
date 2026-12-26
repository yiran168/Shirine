-- Shirine D1 Database Initialization SQL (Material 3 Expressive Dynamic Full-Stack System)

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('superadmin', 'admin', 'user')),
  avatar TEXT DEFAULT '',
  nickname TEXT DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'banned')),
  session_version INTEGER NOT NULL DEFAULT 1,
  workspace_access TEXT NOT NULL DEFAULT 'manage' CHECK(workspace_access IN ('read', 'edit', 'manage')),
  last_checkin_date TEXT,
  checkin_streak INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS users_username_idx ON users(username);
CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider TEXT NOT NULL,
  client_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (provider, client_id, subject)
);
CREATE INDEX IF NOT EXISTS oauth_accounts_user_idx ON oauth_accounts(user_id);
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_states_expiry_idx ON oauth_states(expires_at);
CREATE TABLE IF NOT EXISTS oauth_rate_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_rate_expiry_idx ON oauth_rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS checkin_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checkin_date TEXT NOT NULL,
  points_awarded INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, checkin_date)
);
CREATE INDEX IF NOT EXISTS checkin_user_idx ON checkin_records(user_id);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  alias TEXT,
  permalink TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  cover_focus TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  lang TEXT DEFAULT 'zh_CN',
  pinned INTEGER NOT NULL DEFAULT 0,
  draft INTEGER NOT NULL DEFAULT 0,
  comment_enabled INTEGER NOT NULL DEFAULT 1,
  permission_type TEXT NOT NULL DEFAULT 'public' CHECK(permission_type IN ('public', 'login_required', 'points_required', 'password')),
  required_points INTEGER NOT NULL DEFAULT 0 CHECK(required_points >= 0),
  encrypted INTEGER NOT NULL DEFAULT 0,
  password TEXT DEFAULT '',
  password_hint TEXT DEFAULT '',
  hide_home_content INTEGER NOT NULL DEFAULT 1,
  password_version INTEGER NOT NULL DEFAULT 1,
  published_at INTEGER,
  uid INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS posts_slug_idx ON posts(slug);
CREATE INDEX IF NOT EXISTS posts_perm_idx ON posts(permission_type);
CREATE INDEX IF NOT EXISTS posts_date_idx ON posts(created_at);

CREATE TABLE IF NOT EXISTS post_unlocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  points_spent INTEGER NOT NULL CHECK(points_spent >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, post_id)
);

CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT '',
  cover_focus TEXT NOT NULL DEFAULT '',
  layout TEXT NOT NULL DEFAULT 'masonry',
  columns INTEGER NOT NULL DEFAULT 3,
  tags TEXT DEFAULT '[]',
  hidden INTEGER NOT NULL DEFAULT 0,
  permission_type TEXT NOT NULL DEFAULT 'public' CHECK(permission_type IN ('public', 'login_required', 'points_required', 'password')),
  required_points INTEGER NOT NULL DEFAULT 0 CHECK(required_points >= 0),
  encrypted INTEGER NOT NULL DEFAULT 0,
  password TEXT DEFAULT '',
  password_hint TEXT DEFAULT '',
  password_version INTEGER NOT NULL DEFAULT 1,
  draft INTEGER NOT NULL DEFAULT 0,
  uid INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS album_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  alt TEXT DEFAULT '',
  title TEXT DEFAULT '',
  description TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(album_id, url)
);
CREATE INDEX IF NOT EXISTS album_photos_album_idx ON album_photos(album_id);

CREATE TABLE IF NOT EXISTS album_unlocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  points_spent INTEGER NOT NULL CHECK(points_spent >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, album_id)
);

CREATE TABLE IF NOT EXISTS moments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT '',
  video TEXT NOT NULL DEFAULT '',
  published_at INTEGER,
  location TEXT DEFAULT '',
  mood TEXT DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  draft INTEGER NOT NULL DEFAULT 0,
  uid INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  icon TEXT DEFAULT '',
  draft INTEGER NOT NULL DEFAULT 0,
  uid INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS friends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  desc TEXT DEFAULT '',
  avatar TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  accepted INTEGER NOT NULL DEFAULT 1,
  applicant_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  return_reason TEXT NOT NULL DEFAULT '',
  review_version INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  uid INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS site_configs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS system_configs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  guest_name TEXT DEFAULT '',
  guest_email TEXT DEFAULT '',
  guest_website TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'approved',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS setup_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  completed INTEGER NOT NULL DEFAULT 0,
  initialized_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS point_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  target_id INTEGER,
  idempotency_key TEXT UNIQUE,
  description TEXT DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS point_transactions_user_idx ON point_transactions(user_id);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jti TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS revoked_tokens_jti_idx ON revoked_tokens(jti);
-- Registration SMS: hashes for lookup, encrypted phone numbers, no plaintext codes.
CREATE TABLE IF NOT EXISTS sms_challenges (
  id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  phone_encrypted TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  issued INTEGER NOT NULL DEFAULT 0,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS sms_challenges_phone_idx ON sms_challenges(phone_hash);
CREATE INDEX IF NOT EXISTS sms_challenges_expiry_idx ON sms_challenges(expires_at);
CREATE TABLE IF NOT EXISTS sms_rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sms_rate_expiry_idx ON sms_rate_limits(expires_at);
CREATE TABLE IF NOT EXISTS user_phones (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone_hash TEXT NOT NULL UNIQUE,
  phone_encrypted TEXT NOT NULL,
  verified_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS verified_emails (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  verified_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS account_challenges (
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
);
CREATE INDEX IF NOT EXISTS account_challenges_expiry ON account_challenges(expires_at);
CREATE INDEX IF NOT EXISTS account_challenges_owner ON account_challenges(user_id,purpose);

CREATE TABLE IF NOT EXISTS email_challenges (
  id TEXT PRIMARY KEY,
  recipient_hash TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  issued INTEGER NOT NULL DEFAULT 0,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS email_challenges_recipient_idx ON email_challenges(recipient_hash);
CREATE INDEX IF NOT EXISTS email_challenges_expiry_idx ON email_challenges(expires_at);

CREATE TABLE IF NOT EXISTS discussion_threads (
    key TEXT PRIMARY KEY, policy TEXT NOT NULL DEFAULT 'public' CHECK(policy IN ('public','login_required','off')),
    post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
    moment_id INTEGER UNIQUE REFERENCES moments(id) ON DELETE CASCADE,
    album_id INTEGER UNIQUE REFERENCES albums(id) ON DELETE CASCADE,
    CHECK ((post_id IS NOT NULL)+(moment_id IS NOT NULL)+(album_id IS NOT NULL)=1)
  );
CREATE TABLE IF NOT EXISTS discussion_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, guest_name TEXT NOT NULL DEFAULT '',
    parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE SET NULL,
    content TEXT NOT NULL, images TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
CREATE INDEX IF NOT EXISTS discussion_comments_thread_idx ON discussion_comments(thread_key,pinned,created_at);
CREATE TABLE IF NOT EXISTS discussion_likes (
    comment_id INTEGER NOT NULL REFERENCES discussion_comments(id) ON DELETE CASCADE,
    actor TEXT NOT NULL, PRIMARY KEY(comment_id,actor)
  );

CREATE TABLE IF NOT EXISTS discussion_reactions (
    thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    actor TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(thread_key,actor)
  );
CREATE TABLE IF NOT EXISTS content_reads (
    target TEXT NOT NULL, day INTEGER NOT NULL, total INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(target,day)
  );
CREATE INDEX IF NOT EXISTS content_reads_day_idx ON content_reads(day);
CREATE INDEX IF NOT EXISTS discussion_comments_date_idx ON discussion_comments(created_at,thread_key) WHERE deleted=0;
CREATE INDEX IF NOT EXISTS discussion_response_idx ON discussion_comments(parent_id,thread_key) WHERE deleted=0;
CREATE INDEX IF NOT EXISTS discussion_reaction_date_idx ON discussion_reactions(created_at);
CREATE INDEX IF NOT EXISTS discussion_visible_idx ON discussion_comments(thread_key,deleted);
CREATE INDEX IF NOT EXISTS discussion_user_idx ON discussion_comments(user_id,deleted,id);

CREATE TABLE IF NOT EXISTS media_thumbnails (
  object_key TEXT PRIMARY KEY,
  preview_key TEXT NOT NULL UNIQUE,
  byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 262144)
);
CREATE TABLE IF NOT EXISTS media_names (
  object_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120)
);

CREATE TABLE IF NOT EXISTS storage_media (
  key TEXT PRIMARY KEY, original_name TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '', uploaded TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS discussion_reads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id INTEGER NOT NULL REFERENCES discussion_comments(id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id,comment_id)
);
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  replies INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  friends INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS notification_receipts (
  event TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS notification_date_idx ON notification_receipts(created_at);
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL UNIQUE REFERENCES notification_receipts(event) ON DELETE CASCADE,
  kind TEXT NOT NULL, channel TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  destination TEXT NOT NULL, result TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 1,
  test INTEGER NOT NULL DEFAULT 0, previous INTEGER UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS notification_result_idx ON notification_deliveries(result,id);

CREATE TABLE IF NOT EXISTS discussion_review (
    id INTEGER PRIMARY KEY CHECK (id=1),
    mode TEXT NOT NULL CHECK (mode IN ('direct','guests','all'))
  );
CREATE TABLE IF NOT EXISTS discussion_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    guest_name TEXT NOT NULL DEFAULT '',
    parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE CASCADE,
    content TEXT NOT NULL, images TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
CREATE INDEX IF NOT EXISTS discussion_queue_thread_idx ON discussion_queue(thread_key,id);
CREATE TABLE IF NOT EXISTS discussion_handled (
    comment_id INTEGER PRIMARY KEY REFERENCES discussion_comments(id) ON DELETE CASCADE,
    handled_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
CREATE TABLE IF NOT EXISTS discussion_mutes (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    until_at INTEGER NOT NULL
  );
CREATE INDEX IF NOT EXISTS discussion_reply_idx ON discussion_comments(parent_id,deleted,user_id);
CREATE TABLE IF NOT EXISTS discussion_inbox_start (
    id INTEGER PRIMARY KEY CHECK (id=1), published INTEGER NOT NULL, pending INTEGER NOT NULL
  );
INSERT OR IGNORE INTO discussion_inbox_start(id,published,pending)
    SELECT 1,coalesce((SELECT max(id) FROM discussion_comments),0),coalesce((SELECT max(id) FROM discussion_queue),0);
CREATE TABLE IF NOT EXISTS discussion_inbox_reads (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL, published INTEGER NOT NULL, pending INTEGER NOT NULL,
    PRIMARY KEY(user_id,scope)
  );
CREATE TABLE IF NOT EXISTS discussion_approvals (
    comment_id INTEGER PRIMARY KEY REFERENCES discussion_comments(id) ON DELETE CASCADE,
    queue_id INTEGER NOT NULL UNIQUE
  );

CREATE TABLE IF NOT EXISTS post_public_text (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  body TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS clear_post_public_text
  AFTER UPDATE OF content, draft, permission_type, encrypted, password ON posts
  BEGIN DELETE FROM post_public_text WHERE post_id = OLD.id; END;

CREATE TABLE IF NOT EXISTS post_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    title TEXT NOT NULL, content TEXT NOT NULL, description TEXT NOT NULL,
    category TEXT NOT NULL, tags TEXT NOT NULL, image TEXT NOT NULL, cover_focus TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
CREATE INDEX IF NOT EXISTS post_revisions_post_idx ON post_revisions(post_id, id);
CREATE TABLE IF NOT EXISTS editor_drafts (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slot TEXT NOT NULL, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    moment_id INTEGER REFERENCES moments(id) ON DELETE CASCADE,
    version TEXT NOT NULL, document TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY(user_id, slot)
  );
CREATE INDEX IF NOT EXISTS editor_drafts_age_idx ON editor_drafts(updated_at);
CREATE TABLE IF NOT EXISTS post_reviews (
    post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewer_id INTEGER,
    document TEXT NOT NULL, base_token TEXT NOT NULL, version TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','returned')),
    note TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  );

CREATE TABLE IF NOT EXISTS workbench_rules (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL CHECK(mode IN ('confirm','review','full')),
  comments INTEGER NOT NULL, articles INTEGER NOT NULL, members INTEGER NOT NULL,
  threshold INTEGER NOT NULL CHECK(threshold BETWEEN 80 AND 100),
  daily_limit INTEGER NOT NULL CHECK(daily_limit BETWEEN 1 AND 500),
  endpoint TEXT NOT NULL, model TEXT NOT NULL,
  owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS workbench_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_key TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  operator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK(kind IN ('article','moment','member','comment','queue')),
  target_id INTEGER, automatic INTEGER NOT NULL DEFAULT 0,
  action TEXT NOT NULL DEFAULT 'none', amount INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT 'none', confidence INTEGER,
  state TEXT NOT NULL DEFAULT 'running', stamp TEXT, receipt TEXT, payload TEXT NOT NULL DEFAULT '',
  prepared_at INTEGER, effect TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS workbench_date_idx ON workbench_jobs(created_at);
CREATE INDEX IF NOT EXISTS workbench_state_idx ON workbench_jobs(state,id);
CREATE INDEX IF NOT EXISTS workbench_target_idx ON workbench_jobs(kind,target_id);
CREATE TABLE IF NOT EXISTS workbench_trash (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  thread_key TEXT NOT NULL REFERENCES discussion_threads(key) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL, parent_id INTEGER REFERENCES discussion_comments(id) ON DELETE CASCADE,
  content TEXT NOT NULL, images TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workbench_trash_expiry ON workbench_trash(expires_at);

CREATE TABLE IF NOT EXISTS workbench_reversals (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  operator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS workbench_undo (
  job_id INTEGER PRIMARY KEY REFERENCES workbench_jobs(id) ON DELETE CASCADE,
  post_id INTEGER UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  moment_id INTEGER UNIQUE REFERENCES moments(id) ON DELETE CASCADE,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  previous_value INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL,
  CHECK((post_id IS NOT NULL)+(moment_id IS NOT NULL)+(user_id IS NOT NULL)=1)
);
CREATE INDEX IF NOT EXISTS workbench_undo_expiry ON workbench_undo(expires_at);
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_post
AFTER UPDATE ON posts BEGIN
  DELETE FROM workbench_undo WHERE post_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_moment
AFTER UPDATE ON moments BEGIN
  DELETE FROM workbench_undo WHERE moment_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_member
AFTER UPDATE OF role,status,session_version,points ON users BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_mute
AFTER INSERT ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=NEW.user_id;
END;
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_mute_change
AFTER UPDATE ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.user_id OR user_id=NEW.user_id;
END;
CREATE TRIGGER IF NOT EXISTS clear_workbench_undo_unmute
AFTER DELETE ON discussion_mutes BEGIN
  DELETE FROM workbench_undo WHERE user_id=OLD.user_id;
END;
