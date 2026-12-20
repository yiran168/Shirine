import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

const createdAt = integer("created_at", { mode: "timestamp" })
  .default(sql`(unixepoch())`)
  .notNull();

const updatedAt = integer("updated_at", { mode: "timestamp" })
  .default(sql`(unixepoch())`)
  .notNull();

// Users Table
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  email: text("email").default(""),
  passwordHash: text("password_hash").notNull(),
  salt: text("salt").notNull(),
  role: text("role", { enum: ["superadmin", "admin", "user"] }).default("user").notNull(),
  avatar: text("avatar").default(""),
  nickname: text("nickname").default(""),
  points: integer("points").default(0).notNull(),
  status: text("status", { enum: ["active", "banned"] }).default("active").notNull(),
  sessionVersion: integer("session_version").default(1).notNull(),
  workspaceAccess: text("workspace_access", { enum: ["read", "edit", "manage"] }).default("manage").notNull(),
  lastCheckinDate: text("last_checkin_date"), // YYYY-MM-DD
  checkinStreak: integer("checkin_streak").default(0).notNull(),
  createdAt,
  updatedAt,
}, (table) => ({
  usernameIdx: index("users_username_idx").on(table.username),
  emailIdx: index("users_email_idx").on(table.email),
  pointsCheck: check("users_points_check", sql`${table.points} >= 0`),
}));

// Third-party identities are scoped to the provider application, never to email.
export const oauthAccounts = sqliteTable("oauth_accounts", {
  provider: text("provider").notNull(),
  clientId: text("client_id").notNull(),
  subject: text("subject").notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  createdAt,
}, table => ({ pk: primaryKey({ columns: [table.provider, table.clientId, table.subject] }), userIdx: index("oauth_accounts_user_idx").on(table.userId) }));
export const oauthStates = sqliteTable("oauth_states", {
  stateHash: text("state_hash").primaryKey().notNull(),
  provider: text("provider").notNull(),
  browserHash: text("browser_hash").notNull(),
  payload: text("payload").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, table => ({ expiryIdx: index("oauth_states_expiry_idx").on(table.expiresAt) }));
export const oauthRateLimits = sqliteTable("oauth_rate_limits", {
  bucket: text("bucket").primaryKey().notNull(),
  attempts: integer("attempts").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, table => ({ expiryIdx: index("oauth_rate_expiry_idx").on(table.expiresAt) }));

// Check-in Records
export const checkinRecords = sqliteTable("checkin_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  checkinDate: text("checkin_date").notNull(), // YYYY-MM-DD
  pointsAwarded: integer("points_awarded").notNull(),
  createdAt,
}, (table) => ({
  userDateUnique: unique().on(table.userId, table.checkinDate),
  userIdx: index("checkin_user_idx").on(table.userId),
}));

// Blog Posts
export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  alias: text("alias"),
  permalink: text("permalink"),
  title: text("title").notNull(),
  description: text("description").default("").notNull(),
  content: text("content").notNull(),
  image: text("image").default("").notNull(),
  coverFocus: text("cover_focus").default("").notNull(),
  category: text("category").default("").notNull(),
  tags: text("tags").default("[]").notNull(), // JSON Array
  lang: text("lang").default("zh_CN"),
  pinned: integer("pinned").default(0).notNull(),
  draft: integer("draft").default(0).notNull(),
  commentEnabled: integer("comment_enabled").default(1).notNull(),
  permissionType: text("permission_type", { enum: ["public", "login_required", "points_required", "password"] })
    .default("public")
    .notNull(),
  requiredPoints: integer("required_points").default(0).notNull(),
  encrypted: integer("encrypted").default(0).notNull(),
  password: text("password").default(""),
  passwordHint: text("password_hint").default(""),
  hideHomeContent: integer("hide_home_content").default(1).notNull(),
  passwordVersion: integer("password_version").default(1).notNull(),
  publishedAt: integer("published_at", { mode: "timestamp" }),
  uid: integer("uid").references(() => users.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
}, (table) => ({
  slugIdx: index("posts_slug_idx").on(table.slug),
  permIdx: index("posts_perm_idx").on(table.permissionType),
  dateIdx: index("posts_date_idx").on(table.createdAt),
  requiredPointsCheck: check("posts_required_points_check", sql`${table.requiredPoints} >= 0`),
}));

// Post Unlocks
export const postUnlocks = sqliteTable("post_unlocks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  pointsSpent: integer("points_spent").notNull(),
  createdAt,
}, (table) => ({
  userPostUnique: unique().on(table.userId, table.postId),
  pointsSpentCheck: check("post_unlocks_points_spent_check", sql`${table.pointsSpent} >= 0`),
}));

// Albums
export const albums = sqliteTable("albums", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").unique(),
  title: text("title").notNull(),
  description: text("description").default("").notNull(),
  cover: text("cover").default("").notNull(),
  coverFocus: text("cover_focus").default("").notNull(),
  layout: text("layout").default("masonry").notNull(),
  columns: integer("columns").default(3).notNull(),
  tags: text("tags").default("[]"),
  hidden: integer("hidden").default(0).notNull(),
  permissionType: text("permission_type", { enum: ["public", "login_required", "points_required", "password"] })
    .default("public")
    .notNull(),
  requiredPoints: integer("required_points").default(0).notNull(),
  encrypted: integer("encrypted").default(0).notNull(),
  password: text("password").default(""),
  passwordHint: text("password_hint").default(""),
  passwordVersion: integer("password_version").default(1).notNull(),
  draft: integer("draft").default(0).notNull(),
  uid: integer("uid").references(() => users.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
}, (table) => ({
  requiredPointsCheck: check("albums_required_points_check", sql`${table.requiredPoints} >= 0`),
}));

// Album Photos
export const albumPhotos = sqliteTable("album_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  albumId: integer("album_id").references(() => albums.id, { onDelete: "cascade" }).notNull(),
  url: text("url").notNull(),
  alt: text("alt").default(""),
  title: text("title").default(""),
  description: text("description").default(""),
  tags: text("tags").default("[]"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt,
}, (table) => ({
  albumIdx: index("album_photos_album_idx").on(table.albumId),
  albumUrlUnique: unique().on(table.albumId, table.url),
}));

// Album Unlocks
export const albumUnlocks = sqliteTable("album_unlocks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  albumId: integer("album_id").references(() => albums.id, { onDelete: "cascade" }).notNull(),
  pointsSpent: integer("points_spent").notNull(),
  createdAt,
}, (table) => ({
  userAlbumUnique: unique().on(table.userId, table.albumId),
  pointsSpentCheck: check("album_unlocks_points_spent_check", sql`${table.pointsSpent} >= 0`),
}));

// Moments (动态)
export const moments = sqliteTable("moments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  content: text("content").unique().notNull(),
  video: text("video").default("").notNull(),
  publishedAt: integer("published_at", { mode: "timestamp" }),
  location: text("location").default(""),
  category: text("category").notNull().default(""),
  mood: text("mood").default(""),
  images: text("images").default("[]").notNull(), // JSON [{ src, alt }]
  tags: text("tags").default("[]").notNull(),
  pinned: integer("pinned").default(0).notNull(),
  draft: integer("draft").default(0).notNull(),
  uid: integer("uid").references(() => users.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
});

// Independent Custom Pages
export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  icon: text("icon").default(""),
  draft: integer("draft").default(0).notNull(),
  uid: integer("uid").references(() => users.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
});

// Friends Links
export const friends = sqliteTable("friends", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  desc: text("desc").default(""),
  avatar: text("avatar").notNull(),
  url: text("url").unique().notNull(),
  accepted: integer("accepted").default(1).notNull(),
  applicantId: integer("applicant_id").references(() => users.id, { onDelete: "set null" }),
  returnReason: text("return_reason").notNull().default(""),
  reviewVersion: integer("review_version").notNull().default(0),
  sortOrder: integer("sort_order").default(0).notNull(),
  uid: integer("uid").references(() => users.id, { onDelete: "set null" }),
  createdAt,
  updatedAt,
});

// Site Configuration
export const siteConfigs = sqliteTable("site_configs", {
  key: text("key").primaryKey(),
  value: text("value").notNull(), // JSON
  updatedAt,
});

// System Configuration
export const systemConfigs = sqliteTable("system_configs", {
  key: text("key").primaryKey(),
  value: text("value").notNull(), // JSON
  updatedAt,
});

// Comments
export const comments = sqliteTable("comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  guestName: text("guest_name").default(""),
  guestEmail: text("guest_email").default(""),
  guestWebsite: text("guest_website").default(""),
  status: text("status").default("approved").notNull(),
  createdAt,
});

// Visits / Analytics
export const visits = sqliteTable("visits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  path: text("path").notNull(),
  ip: text("ip").notNull(),
  userAgent: text("user_agent").default(""),
  createdAt,
});

// System Setup State (Zero Concurrency Race)
export const setupState = sqliteTable("setup_state", {
  id: integer("id").primaryKey(),
  completed: integer("completed").default(0).notNull(),
  initializedAt: integer("initialized_at", { mode: "timestamp" })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => ({
  idCheck: check("setup_state_id_check", sql`${table.id} = 1`),
}));

// Point Transactions Ledger (V8-P0-01)
export const pointTransactions = sqliteTable("point_transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  type: text("type").notNull(),
  amount: integer("amount").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  targetId: integer("target_id"),
  idempotencyKey: text("idempotency_key").unique(),
  description: text("description").default(""),
  createdAt,
}, (table) => ({
  userIdx: index("point_transactions_user_idx").on(table.userId),
}));

// Revoked Tokens (Per-session revocation: V8-P0-09, V8-P0-10)
export const revokedTokens = sqliteTable("revoked_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  jti: text("jti").notNull().unique(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt,
}, (table) => ({
  jtiIdx: index("revoked_tokens_jti_idx").on(table.jti),
}));
export const smsChallenges = sqliteTable("sms_challenges", {
  id: text("id").primaryKey(),
  phoneHash: text("phone_hash").notNull(),
  browserHash: text("browser_hash").notNull(),
  codeHash: text("code_hash").notNull(),
  phoneEncrypted: text("phone_encrypted").notNull(),
  expiresAt: integer("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  issued: integer("issued").notNull().default(0),
  usedAt: integer("used_at"),
}, table => ({ phoneIdx: index("sms_challenges_phone_idx").on(table.phoneHash), expiryIdx: index("sms_challenges_expiry_idx").on(table.expiresAt) }));
export const smsRateLimits = sqliteTable("sms_rate_limits", {
  bucket: text("bucket").primaryKey(), attempts: integer("attempts").notNull(), expiresAt: integer("expires_at").notNull(),
}, table => ({ expiryIdx: index("sms_rate_expiry_idx").on(table.expiresAt) }));
export const userPhones = sqliteTable("user_phones", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  phoneHash: text("phone_hash").notNull().unique(), phoneEncrypted: text("phone_encrypted").notNull(), verifiedAt: integer("verified_at").notNull(),
});
export const emailChallenges = sqliteTable("email_challenges", {
  id:text("id").primaryKey(), recipientHash:text("recipient_hash").notNull(), browserHash:text("browser_hash").notNull(), codeHash:text("code_hash").notNull(),
  expiresAt:integer("expires_at").notNull(), attempts:integer("attempts").notNull().default(0), issued:integer("issued").notNull().default(0), usedAt:integer("used_at"),
}, table=>({recipientIdx:index("email_challenges_recipient_idx").on(table.recipientHash),expiryIdx:index("email_challenges_expiry_idx").on(table.expiresAt)}));
