#!/usr/bin/env bun
/**
 * Shirine Cloudflare Full-Stack Deployment Runner
 *
 * Deployment sequence
 * 1. Resolves Cloudflare API credentials and target environment variables.
 * 2. Ensures D1 database exists (creates on Cloudflare if missing).
 * 3. Dynamically fetches the real Cloudflare D1 database UUID via `wrangler d1 list --json`.
 * 4. Ensures R2 storage bucket exists (creates on Cloudflare if missing).
 * 5. Generates an ignored Wrangler configuration without rewriting the tracked template.
 * 6. Executes D1 database schema migration (`./src/db/schema.sql`) non-interactively with `-y`.
 * 7. Deploys the backend Cloudflare Worker (`shirine-server`).
 * 8. Synchronizes production secrets (e.g. JWT_SECRET) if provided.
 * 9. Builds and deploys the frontend Astro application to Cloudflare Pages.
 */

import { buildRecord, stampPagesConfig } from "./release-info";
import { checkBindings } from "./cloudflare-sizes.mjs";
import { stagePagesRollout } from "./pages-rollout.mjs";
import { checkEntryProbes, entryProbes, productionOrigin } from "./pages-readiness.mjs";
import { serverReport } from "./check-cloudflare-server.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const serverDir = path.join(rootDir, "server");
const clientDir = path.join(rootDir, "client");
const bunExec = process.execPath;

// Helper to extract and format env variables
const getEnv = (name: string, fallback = ""): string => {
  return (process.env[name] || fallback).trim();
};

const DB_NAME = getEnv("DB_NAME", "shirine-db");
const WORKER_NAME = getEnv("WORKER_NAME", "shirine-server");
const R2_BUCKET_NAME = getEnv("R2_BUCKET_NAME", "shirine-storage");
const PAGES_NAME = getEnv("PAGES_NAME", "shirine");
const PUBLIC_API_URL = getEnv("PUBLIC_API_URL", getEnv("API_URL", ""));
const PUBLIC_R2_URL = getEnv("PUBLIC_R2_URL", "");
const D1_DATABASE_ID = getEnv("D1_DATABASE_ID", "");
const CF_API_TOKEN = getEnv("CLOUDFLARE_API_TOKEN", getEnv("CF_API_TOKEN", ""));
const CF_ACCOUNT_ID = getEnv("CLOUDFLARE_ACCOUNT_ID", getEnv("CF_ACCOUNT_ID", ""));

// Production bindings sent to the Worker secret store.
const WORKER_SECRET_KEYS = [
  "JWT_SECRET",
  "CF_TURNSTILE_SECRET",
  "ANALYTICS_TOKEN", "ANALYTICS_ACCOUNT", "ANALYTICS_SCRIPT", "ANALYTICS_DATABASE", "ANALYTICS_BUCKET",
  "SETUP_TOKEN",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "ALLOWED_ORIGINS",
] as const;

// Check credentials before network calls
function checkCredentials(isPrepareOnly = false) {
  if (isPrepareOnly) return;
  if (!CF_API_TOKEN) {
    if (process.env.CI) {
      console.error("\n❌ [Deploy Error] CLOUDFLARE_API_TOKEN environment variable is missing!");
      console.error("Please add CLOUDFLARE_API_TOKEN to your GitHub repository secrets:");
      console.error("Settings -> Secrets and variables -> Actions -> Repository secrets\n");
      process.exit(1);
    } else {
      console.warn("⚠️ [Deploy Warning] CLOUDFLARE_API_TOKEN is not set in environment. Wrangler will attempt to use cached local login.");
    }
  }
}

// Run wrangler with Bun runner
function runWrangler(args: string[], cwd: string = serverDir, stdin?: string): { exitCode: number; stdout: string; stderr: string } {
  const envVars = {
    ...process.env,
    ...(CF_API_TOKEN ? { CLOUDFLARE_API_TOKEN: CF_API_TOKEN } : {}),
    ...(CF_ACCOUNT_ID ? { CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT_ID } : {}),
  };

  const proc = Bun.spawnSync([bunExec, "run", "--cwd", cwd, "wrangler", ...args], {
    env: envVars,
    ...(stdin !== undefined ? { stdin: Buffer.from(stdin) } : {}),
    cwd,
  });

  return {
    exitCode: proc.exitCode ?? 1,
    stdout: proc.stdout ? proc.stdout.toString() : "",
    stderr: proc.stderr ? proc.stderr.toString() : "",
  };
}

// Extract JSON array even when CLI prefixes output with banners or update warnings like [WARNING]
export function extractJsonArray(text: string): any[] | null {
  // Match array of objects [ { ... } ]
  const match = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  // Also handle empty array: [ ]
  const emptyMatch = text.match(/\[\s*\]/);
  if (emptyMatch) {
    try {
      const parsed = JSON.parse(emptyMatch[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return null;
}

// Strip comments and trailing commas for clean JSON parsing
export function stripJsonCommentsAndTrailingCommas(jsonc: string): string {
  return jsonc
    .replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, match => match.startsWith('"') ? match : "")
    .replace(/"(?:\\.|[^"\\])*"|,\s*([\]}])/g, (match, close) => close || match);
}

export function collectWorkerSecrets(source: Record<string, string | undefined> = process.env): Record<string, string> {
  const secrets: Record<string, string> = {};
  for (const key of WORKER_SECRET_KEYS) {
    const val = source[key];
    if (val && val.trim() && val !== "dev_fallback_jwt_secret_please_set_in_wrangler_secrets") {
      secrets[key] = val.trim();
    }
  }
  return secrets;
}

async function syncWorkerSecrets(workerName: string): Promise<void> {
  const secrets = collectWorkerSecrets();
  const keys = Object.keys(secrets);
  if (keys.length === 0) {
    console.log("ℹ️ No production worker secrets provided; skipping secret sync.");
    return;
  }

  console.log(`🔐 Synchronizing ${keys.length} worker secret(s) (${keys.join(", ")})...`);
  // Pass the payload through stdin. No plaintext secret file or command line argument.
  const bulk = runWrangler(["secret", "bulk", "--name", workerName], serverDir, JSON.stringify(secrets));
  if (bulk.exitCode === 0) return;
  console.warn("Bulk secret upload failed. Retrying each binding individually.");
  for (const [key, value] of Object.entries(secrets)) {
    const result = runWrangler(["secret", "put", key, "--name", workerName], serverDir, value);
    if (result.exitCode !== 0) throw new Error(`Failed to synchronize worker secret ${key}`);
  }
}

// Discover the former r2.dev host without enabling public access. A site can also
// have an independent historical custom domain configured in D1 or PUBLIC_R2_URL.
export async function managedR2Origin(account: string, bucket: string, token: string, request = fetch): Promise<string> {
  if (!account || !bucket || !token) return "";
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/r2/buckets/${encodeURIComponent(bucket)}/domains/managed`;
  const response = await request(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Could not read the R2 domain (HTTP ${response.status})`);
  const data = await response.json() as { success?: boolean; result?: { domain?: string; enabled?: boolean } };
  const host = data.result?.domain;
  if (!data.success || typeof host !== "string" || !/^pub-[a-z0-9-]+\.r2\.dev$/i.test(host)) {
    throw new Error("Invalid R2 domain response. Refusing to publish with an unverified storage origin.");
  }
  return "https://" + host.toLowerCase();
}

// 1. Prepare Backend Configuration (D1 creation, UUID discovery, R2 creation, config patch)
export async function prepareBackendConfig(isPrepareOnly = false): Promise<string> {
  console.log(`\n🔍 [1/4] Preparing Cloudflare Backend Configuration...`);
  console.log(`   • Worker Name: ${WORKER_NAME}`);
  console.log(`   • D1 Database: ${DB_NAME}`);
  console.log(`   • R2 Bucket:   ${R2_BUCKET_NAME}`);

  checkCredentials(isPrepareOnly);

  let resolvedUuid = D1_DATABASE_ID;

  if (!resolvedUuid && !isPrepareOnly) {
    // Attempt to create D1 database if not exists
    console.log(`📦 Checking D1 Database "${DB_NAME}"...`);
    const createResult = runWrangler(["d1", "create", DB_NAME]);

    if (createResult.exitCode === 0) {
      console.log(`✅ Created D1 database "${DB_NAME}"`);
      // Try to parse database_id from output
      const match =
        createResult.stdout.match(/database_id\s*[=:]\s*["']?([0-9a-fA-F-]{36})["']?/) ||
        createResult.stdout.match(/["']([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})["']/);
      if (match) {
        resolvedUuid = match[1];
      }
    } else {
      if (
        createResult.stderr.includes("already exists") ||
        createResult.stdout.includes("already exists") ||
        createResult.stderr.includes("already taken") ||
        createResult.stderr.includes("10021")
      ) {
        console.log(`ℹ️ D1 database "${DB_NAME}" already exists on Cloudflare.`);
      } else {
        console.warn(`⚠️ Note from D1 create: ${createResult.stderr.trim() || createResult.stdout.trim()}`);
      }
    }

    // Query D1 list to resolve real UUID
    if (!resolvedUuid) {
      console.log(`🔎 Resolving D1 UUID via "wrangler d1 list --json"...`);
      const listResult = runWrangler(["d1", "list", "--json"]);
      if (listResult.exitCode === 0 && listResult.stdout) {
        const list = extractJsonArray(listResult.stdout);
        if (list) {
          const match = list.find((item: any) => item && (item.name === DB_NAME || item.DatabaseName === DB_NAME));
          if (match && (match.uuid || match.database_id)) {
            resolvedUuid = match.uuid || match.database_id;
          }
        } else {
          // Fallback: search for UUID in raw stdout
          const regex = new RegExp(`["']?${DB_NAME}["']?[\\s\\S]*?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})`);
          const fallbackMatch = listResult.stdout.match(regex);
          if (fallbackMatch) {
            resolvedUuid = fallbackMatch[1];
          }
        }
      }
    }
  }

  // Ensure R2 bucket exists when Cloudflare token is available
  if (!isPrepareOnly && R2_BUCKET_NAME && CF_API_TOKEN) {
    console.log(`🪣 Checking R2 Bucket "${R2_BUCKET_NAME}"...`);
    const r2Result = runWrangler(["r2", "bucket", "create", R2_BUCKET_NAME]);
    if (r2Result.exitCode === 0) {
      console.log(`✅ Created R2 bucket "${R2_BUCKET_NAME}"`);
    } else if (
      r2Result.stderr.includes("already exists") ||
      r2Result.stdout.includes("already exists")
    ) {
      console.log(`ℹ️ R2 bucket "${R2_BUCKET_NAME}" already exists.`);
    } else {
      console.warn(`⚠️ Note from R2 bucket create: ${r2Result.stderr.trim() || r2Result.stdout.trim()}`);
    }
  }

  const template = readFileSync(path.join(serverDir, "wrangler.jsonc"), "utf-8");
  const config = JSON.parse(stripJsonCommentsAndTrailingCommas(template));
  const database = config.d1_databases.find((item: any) => item.binding === "DB");
  const storage = config.r2_buckets.find((item: any) => item.binding === "STORAGE");
  if (!database || !storage) throw new Error("Expected DB and STORAGE bindings in server/wrangler.jsonc");
  database.database_id = resolvedUuid || database.database_id;
  database.database_name = DB_NAME;
  storage.bucket_name = R2_BUCKET_NAME;
  config.name = WORKER_NAME;
  config.vars.PUBLIC_R2_URL = PUBLIC_R2_URL;
  if (!isPrepareOnly) {
    config.vars.ENVIRONMENT = "production";
    delete config.vars.JWT_SECRET;
    const origin = await managedR2Origin(CF_ACCOUNT_ID, R2_BUCKET_NAME, CF_API_TOKEN);
    if (origin) config.vars.MANAGED_R2_ORIGIN = origin;
  }
  writeFileSync(path.join(serverDir, "wrangler.json"), JSON.stringify(config, null, 2), "utf-8");
  console.log("Generated server/wrangler.json from the deployment template.");
  return resolvedUuid;
}

// Wrangler emits one result set per PRAGMA in command order. Fall back to
// idempotent ALTERs if an older CLI does not report a complete schema.
export function columnMigrationPlan(commands: string[], inspect: (sql: string) => string): string[] {
  const entries = commands.map(command => {
    const match = /^ALTER TABLE (\w+) ADD COLUMN (\w+) /i.exec(command);
    if (!match) throw new Error("Expected an additive D1 column migration");
    return { table: match[1], column: match[2], command };
  });
  const tables = [...new Set(entries.map(entry => entry.table))];
  if (!tables.length) return [];
  const output = inspect(tables.map(table => `PRAGMA table_info("${table}");`).join("\n"));
  const results = extractJsonArray(output);
  if (!results || results.length !== tables.length) return commands;
  const existing = new Set<string>();
  for (const [i, table] of tables.entries()) {
    const result = results[i];
    if (!result?.success || !Array.isArray(result.results) || !result.results.length) return commands;
    for (const row of result.results) {
      if (typeof row?.name !== "string") return commands;
      existing.add(`${table}.${row.name}`);
    }
  }
  return entries.filter(({ table, column }) => !existing.has(`${table}.${column}`)).map(item => item.command);
}

// 2. Run D1 Database Migration
export async function migrateDatabase(): Promise<void> {
  console.log(`\n🚀 [2/4] Executing D1 Database Schema Migration...`);
  const schemaFile = "./src/db/schema.sql";
  const absSchemaFile = path.join(serverDir, "src", "db", "schema.sql");

  if (!existsSync(absSchemaFile)) {
    throw new Error(`Schema file not found at: ${absSchemaFile}`);
  }

  console.log(`   • Target Database: ${DB_NAME}`);
  console.log(`   • SQL File:        ${schemaFile}`);
  console.log(`   • Command:         wrangler d1 execute ${DB_NAME} --remote --file=${schemaFile} -y`);

  const res = runWrangler(["d1", "execute", DB_NAME, "--remote", `--file=${schemaFile}`, "-y"], serverDir);

  if (res.exitCode === 0) {
    console.log(`✅ Database migration completed successfully!`);
    if (res.stdout) console.log(res.stdout.trim());
  } else {
    console.error(`❌ Migration failed with exit code ${res.exitCode}:`);
    if (res.stdout) console.error(res.stdout.trim());
    if (res.stderr) console.error(res.stderr.trim());
    throw new Error("Required D1 schema migration failed. Deployment stopped before changing the Worker.");
  }

  // Ensure existing deployments have all newly added columns
  const migrationCommands = [
    "ALTER TABLE posts ADD COLUMN published_at INTEGER;",
    "ALTER TABLE moments ADD COLUMN published_at INTEGER;",
    "ALTER TABLE moments ADD COLUMN category TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE moments ADD COLUMN video TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN cover_focus TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE albums ADD COLUMN cover_focus TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE post_reviews ADD COLUMN reviewer_id INTEGER;",
    "ALTER TABLE workbench_jobs ADD COLUMN prepared_at INTEGER;",
    "ALTER TABLE workbench_jobs ADD COLUMN effect TEXT;",
    "ALTER TABLE post_revisions ADD COLUMN cover_focus TEXT NOT NULL DEFAULT '';",
    // albums
    "ALTER TABLE albums ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE albums ADD COLUMN password TEXT DEFAULT '';",
    "ALTER TABLE albums ADD COLUMN password_hint TEXT DEFAULT '';",
    "ALTER TABLE albums ADD COLUMN password_version INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE albums ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE albums ADD COLUMN permission_type TEXT NOT NULL DEFAULT 'public';",
    "ALTER TABLE albums ADD COLUMN required_points INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE albums ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE albums ADD COLUMN tags TEXT DEFAULT '[]';",
    "ALTER TABLE albums ADD COLUMN layout TEXT NOT NULL DEFAULT 'masonry';",
    "ALTER TABLE albums ADD COLUMN columns INTEGER NOT NULL DEFAULT 3;",
    "ALTER TABLE albums ADD COLUMN uid INTEGER REFERENCES users(id) ON DELETE SET NULL;",

    // users
    "ALTER TABLE users ADD COLUMN email TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN bio TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN nickname TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT '';",
    "ALTER TABLE users ADD COLUMN points INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active';",
    "ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE users ADD COLUMN workspace_access TEXT NOT NULL DEFAULT 'manage' CHECK(workspace_access IN ('read', 'edit', 'manage'));",
    "ALTER TABLE users ADD COLUMN last_checkin_date TEXT;",
    "ALTER TABLE users ADD COLUMN checkin_streak INTEGER NOT NULL DEFAULT 0;",

    // posts
    "ALTER TABLE posts ADD COLUMN alias TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN permalink TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN summary TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE posts ADD COLUMN password TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN password_hint TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN password_version INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE posts ADD COLUMN hide_home_content INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE posts ADD COLUMN comment_enabled INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE posts ADD COLUMN permission_type TEXT NOT NULL DEFAULT 'public';",
    "ALTER TABLE posts ADD COLUMN required_points INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE posts ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE posts ADD COLUMN lang TEXT DEFAULT 'zh_CN';",
    "ALTER TABLE posts ADD COLUMN category TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN tags TEXT DEFAULT '[]';",
    "ALTER TABLE posts ADD COLUMN image TEXT DEFAULT '';",
    "ALTER TABLE posts ADD COLUMN uid INTEGER REFERENCES users(id) ON DELETE SET NULL;",

    // moments
    "ALTER TABLE moments ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE moments ADD COLUMN location TEXT DEFAULT '';",
    "ALTER TABLE moments ADD COLUMN mood TEXT DEFAULT '';",
    "ALTER TABLE moments ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE moments ADD COLUMN tags TEXT DEFAULT '[]';",
    "ALTER TABLE moments ADD COLUMN images TEXT DEFAULT '[]';",
    "ALTER TABLE moments ADD COLUMN uid INTEGER REFERENCES users(id) ON DELETE SET NULL;",

    // friends
    "ALTER TABLE friends ADD COLUMN desc TEXT DEFAULT '';",
    "ALTER TABLE friends ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE friends ADD COLUMN accepted INTEGER NOT NULL DEFAULT 1;",
    "ALTER TABLE friends ADD COLUMN uid INTEGER REFERENCES users(id) ON DELETE SET NULL;",
    "ALTER TABLE friends ADD COLUMN applicant_id INTEGER REFERENCES users(id) ON DELETE SET NULL;",
    "ALTER TABLE friends ADD COLUMN return_reason TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE friends ADD COLUMN review_version INTEGER NOT NULL DEFAULT 0;",

    // pages
    "ALTER TABLE pages ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;",
    "ALTER TABLE pages ADD COLUMN uid INTEGER REFERENCES users(id) ON DELETE SET NULL;",
  ];
  const pending = columnMigrationPlan(migrationCommands, command => {
    const result = runWrangler(["d1", "execute", DB_NAME, "--remote", `--command=${command}`, "--json", "-y"], serverDir);
    return result.exitCode === 0 ? result.stdout : "";
  });
  console.log(`D1 column migrations to check: ${pending.length} of ${migrationCommands.length}`);
  for (const cmd of pending) {
    const result = runWrangler(["d1", "execute", DB_NAME, "--remote", `--command=${cmd}`, "-y"], serverDir);
    if (result.exitCode && !/duplicate column name/i.test(result.stderr + result.stdout)) {
      throw new Error(`D1 column migration failed. Deployment stopped at ${cmd}`);
    }
  }
  for (const migration of ["20261001-profile-socials", "20261005-default-hue", "20261214-profile-feishu"]) {
    const result = runWrangler(["d1", "execute", DB_NAME, "--remote", `--file=./src/db/migrations/${migration}.sql`, "-y"], serverDir);
    if (result.exitCode !== 0) throw new Error(`Migration ${migration} failed. Deployment stopped.`);
    console.log(`✅ Migration ${migration} checked.`);
  }
}

// 3. Deploy Backend Worker
export async function deployServer(): Promise<void> {
  console.log(`\n⚡ [3/4] Deploying Backend Worker to Cloudflare Workers...`);

  checkCredentials(false);
  const databaseId = await prepareBackendConfig(false);
  if (!databaseId || databaseId === "shirine-db-id") {
    throw new Error("Missing D1 database UUID. Check D1 permissions or set D1_DATABASE_ID.");
  }
  // Check the actual production configuration before changing remote data.
  const config = JSON.parse(readFileSync(path.join(serverDir,"wrangler.json"),"utf8"));
  checkBindings({ ...config.vars, ...collectWorkerSecrets() });
  const preview = runWrangler(["deploy", "--dry-run", "--config", "wrangler.json", "--outdir=dist"], serverDir);
  if (preview.exitCode !== 0) throw new Error("API Worker preflight failed. Remote migrations were not run.");
  const report = serverReport();
  console.log("Cloudflare API Worker preflight",report);
  config.vars.SHIRINE_RELEASE = JSON.stringify(buildRecord(report.workerBytes));
  checkBindings({ ...config.vars, ...collectWorkerSecrets() });
  writeFileSync(path.join(serverDir,"wrangler.json"),JSON.stringify(config,null,2),"utf8");
  await migrateDatabase();

  console.log("🚀 Running wrangler deploy in ./server ...");
  const deployRes = runWrangler(["deploy", "--config", "wrangler.json"], serverDir);

  if (deployRes.exitCode !== 0) {
    console.error(`❌ Worker deployment failed:`);
    if (deployRes.stdout) console.error(deployRes.stdout.trim());
    if (deployRes.stderr) console.error(deployRes.stderr.trim());
    process.exit(deployRes.exitCode);
  }

  console.log(`✅ Backend Worker deployed successfully!`);

  // Synchronize production secrets after the Worker has been created.
  await syncWorkerSecrets(WORKER_NAME);
}

// The Pages /api route prefers the service binding. Only explicitly configured
// public API endpoints may be embedded in a client build.
export function publicApiEndpoint(value: string): string {
  const raw = value.trim();
  if (!raw || raw === "/api" || raw === "/api/") return "";
  const invalid = new Error("PUBLIC_API_URL must be a public HTTPS API URL without credentials, query or fragment.");
  let url: URL;
  try { url = new URL(raw); } catch { throw invalid; }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      /[\s\\?#]/.test(raw)) throw invalid;
  return url.href.replace(/\/+$/, "");
}

export function clientBuildEnvironment(source: Record<string, string | undefined>, publicApi: string) {
  const env = { ...source };
  for (const key of [...WORKER_SECRET_KEYS, "CLOUDFLARE_API_TOKEN", "CF_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID",
    "CF_ACCOUNT_ID", "D1_DATABASE_ID", "PUBLIC_R2_URL", "MANAGED_R2_ORIGIN", "API_URL", "GITHUB_TOKEN", "GH_TOKEN"]) {
    delete env[key];
  }
  return { ...env, NODE_ENV: "production", ASTRO_TELEMETRY_DISABLED: "1", PUBLIC_API_URL: publicApiEndpoint(publicApi) };
}

// 4. Deploy Frontend Client (Cloudflare Pages)
export async function deployClient(): Promise<void> {
  const buildEnv = clientBuildEnvironment(process.env, PUBLIC_API_URL);
  console.log(`\n🌐 [4/4] Building and Deploying Frontend to Cloudflare Pages...`);
  console.log(`   • Project Name:   ${PAGES_NAME}`);
  console.log(`   • API: ${buildEnv.PUBLIC_API_URL ? "service binding with HTTPS fallback" : "same-origin service binding"}`);

  checkCredentials(false);

  // Build client with Bun
  console.log(`🔨 Building client Astro project...`);
  const buildProc = Bun.spawnSync([bunExec, "run", "build"], {
    cwd: clientDir,
    env: buildEnv,
    stdout: "inherit",
    stderr: "inherit",
  });

  if (buildProc.exitCode !== 0) {
    console.error(`❌ Client build failed with exit code ${buildProc.exitCode}`);
    process.exit(buildProc.exitCode ?? 1);
  }
  console.log(`✅ Client built successfully into ./client/dist`);
  function preflight() {
    const limits = Bun.spawnSync([bunExec, path.join(rootDir, "scripts/check-cloudflare-limits.mjs")], { stdout: "pipe", stderr: "inherit" });
    if (limits.exitCode !== 0) throw new Error("Cloudflare size validation failed; deployment stopped");
    return JSON.parse(limits.stdout.toString());
  }
  // The new release must stand on its own. Only then add compatibility files
  // and stamp the size and file count of what is actually being published.
  let report = preflight();
  const onMain = process.env.GITHUB_REF === "refs/heads/main";
  const probes = onMain ? entryProbes(path.join(clientDir, "dist", "_astro")) : [];
  if (process.env.SHIRINE_PAGES_ROLLOUT === "1") {
    const rollout = stagePagesRollout({
      root: rootDir, project: PAGES_NAME, commit: process.env.GITHUB_SHA, staticFiles: report.staticFiles,
    });
    console.log("Pages bundle continuity", rollout);
    if (rollout.retained) report = preflight();
  }
  console.log("Cloudflare Pages preflight", report);
  const release = buildRecord(report.workerBytes,{staticFiles:report.staticFiles,largestBytes:report.largestBytes});

  // Pages _redirects cannot proxy external domains. The server-side /api
  // route handles the optional HTTP fallback and preserves signed media paths.
  const clientWranglerPath = path.join(clientDir, "wrangler.toml");
  const template = readFileSync(clientWranglerPath,"utf8");
  const pagesConfig = template.includes("[[services]]")
    ? template.replace(/service = "[^"]*"/, `service = "${WORKER_NAME}"`)
    : template + `\n[[services]]\nbinding = "SHIRINE_SERVER"\nservice = "${WORKER_NAME}"\n`;

  // Ensure Cloudflare Pages project exists
  console.log(`📦 Checking Cloudflare Pages project "${PAGES_NAME}"...`);
  const createProjRes = runWrangler([
    "pages",
    "project",
    "create",
    PAGES_NAME,
    "--production-branch=main",
    "--compatibility-flags=nodejs_compat"
  ], clientDir);
  if (createProjRes.exitCode === 0) {
    console.log(`✅ Created Cloudflare Pages project "${PAGES_NAME}"`);
  } else if (
    createProjRes.stderr.includes("already exists") ||
    createProjRes.stdout.includes("already exists") ||
    createProjRes.stderr.includes("8000002") ||
    createProjRes.stdout.includes("8000002")
  ) {
    console.log(`ℹ️ Cloudflare Pages project "${PAGES_NAME}" already exists on Cloudflare.`);
  } else {
    console.warn(`⚠️ Note from Pages project create: ${createProjRes.stderr.trim() || createProjRes.stdout.trim()}`);
  }

  // Deploy to Cloudflare Pages
  console.log(`🚀 Deploying ./client/dist to Cloudflare Pages project "${PAGES_NAME}"...`);
  let pagesRes: ReturnType<typeof runWrangler>;
  try {
    writeFileSync(clientWranglerPath, stampPagesConfig(pagesConfig,release), "utf8");
    pagesRes = runWrangler(["pages", "deploy", "dist", `--project-name=${PAGES_NAME}`], clientDir);
  } finally {
    writeFileSync(clientWranglerPath,template,"utf8");
  }

  if (pagesRes.exitCode !== 0) {
    console.error(`❌ Cloudflare Pages deployment failed:`);
    if (pagesRes.stdout) console.error(pagesRes.stdout.trim());
    if (pagesRes.stderr) console.error(pagesRes.stderr.trim());
    process.exit(pagesRes.exitCode);
  }

  console.log(`✅ Frontend deployed successfully to Cloudflare Pages!`);
  if (pagesRes.stdout) {
    console.log(pagesRes.stdout.trim());
  }
  if (onMain) {
    const origin = productionOrigin(pagesRes.stdout, PAGES_NAME);
    if (!origin || !probes.length) {
      console.warn("::warning::Unable to identify the production Pages origin or entry bundles. Check the site manually.");
      return;
    }
    const readiness = await checkEntryProbes(origin, probes);
    console.log("Pages entry readiness", readiness);
    if (readiness.missing.length) {
      console.warn("::warning::Pages did not serve the expected public bundles after retries. Check access rules and deployment propagation.");
    }
  }
}

// Main CLI dispatch
async function main() {
  const args = process.argv.slice(2);

  if (args.includes("--prepare")) {
    await prepareBackendConfig(true);
    return;
  }

  if (args.includes("--migrate")) {
    await migrateDatabase();
    return;
  }

  if (args.includes("--server")) {
    await deployServer();
    return;
  }

  if (args.includes("--client")) {
    await deployClient();
    return;
  }

  // Default: Deploy both server and client
  console.log(`====================================================`);
  console.log(`🌸 Starting Shirine Full-Stack Cloudflare Deployment`);
  console.log(`====================================================`);
  await deployServer();
  await deployClient();
  console.log(`\n🎉 Shirine full-stack deployment completed successfully!`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(`\n❌ Deployment encountered fatal error:`, err);
    process.exit(1);
  });
}
