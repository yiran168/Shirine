import { describe, it, expect } from "bun:test";
import { readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dir, "../..");
const deployYmlPath = path.join(rootDir, ".github/workflows/deploy.yml");
const rootPkgPath = path.join(rootDir, "package.json");
const serverPkgPath = path.join(rootDir, "server/package.json");
const deployScriptPath = path.join(rootDir, "scripts/deploy.ts");
const wranglerJsoncPath = path.join(rootDir, "server/wrangler.jsonc");
const schemaSqlPath = path.join(rootDir, "server/src/db/schema.sql");

describe("Tier 4 - Scenario: Shirine deployment workflows", () => {
  it("checks immutable action revisions, least privilege and matching toolchains across workflows", () => {
    for (const file of ["ci", "deploy", "docs"]) {
      const workflow = Bun.YAML.parse(readFileSync(path.join(rootDir, ".github/workflows", file + ".yml"), "utf8"));
      expect(workflow.permissions).toEqual({ contents: file === "docs" ? "write" : "read" });
      for (const job of Object.values(workflow.jobs) as any[]) {
        const steps = job.steps.filter((s: any) => s.uses);
        for (const step of steps) expect(step.uses).toMatch(/^[\w.-]+\/[\w.-]+@[a-f\d]{40}$/);
        const action = (name: string) => steps.find((s: any) => s.uses.startsWith(name + "@"));
        expect(action("actions/checkout")?.with?.["persist-credentials"]).toBe(false);
        expect(action("actions/setup-node")?.with).toMatchObject({ "node-version": 24, "package-manager-cache": false });
        expect(action("oven-sh/setup-bun")?.with?.["bun-version"]).toMatch(/^\d+\.\d+\.\d+$/);
      }
      if (file === "deploy") {
        expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
        expect(workflow.jobs["deploy-server"].needs).toBe("validate");
        expect(workflow.jobs["deploy-client"].needs).toBe("deploy-server");
        const steps = workflow.jobs.validate.steps.map((step: any) => step.run);
        expect(steps.indexOf("bun run build:server")).toBeGreaterThan(-1);
        expect(steps.indexOf("node scripts/check-api-runtime.mjs")).toBeGreaterThan(steps.indexOf("bun run build:server"));
        expect(steps.indexOf("bun run build:client")).toBeGreaterThan(-1);
        expect(steps.indexOf("node scripts/check-pages-render.mjs")).toBeGreaterThan(steps.indexOf("bun run build:client"));
      } else {
        const steps = (Object.values(workflow.jobs)[0] as any).steps;
        const build = steps.findIndex((s: any) => s.run === "bun run build");
        const checkLinks = steps.findIndex((s: any) => s.run === "node scripts/check-docs-links.mjs");
        expect(build).toBeGreaterThan(-1);
        expect(checkLinks).toBeGreaterThan(build);
        if (file === "ci") {
          expect(steps.findIndex((s: any) => s.run === "node scripts/check-api-runtime.mjs")).toBeGreaterThan(build);
          expect(steps.findIndex((s: any) => s.run === "node scripts/check-pages-render.mjs")).toBeGreaterThan(build);
        }
        if (file === "docs") {
          const publish = steps.findIndex((s: any) => s.uses?.startsWith("peaceiris/actions-gh-pages@"));
          expect(publish).toBeGreaterThan(checkLinks);
        }
      }
    }
  });

  it("restores only public Pages bundles on main and keeps private R2 checks after publication", () => {
    const jobs = Bun.YAML.parse(readFileSync(deployYmlPath, "utf8")).jobs;
    const steps = jobs["deploy-client"].steps;
    const cache = steps.find((s: any) => s.id === "pages-bundles");
    expect(cache.uses).toMatch(/^actions\/cache@[a-f0-9]{40}$/);
    expect(cache.if).toBe("github.ref == 'refs/heads/main' && vars.PAGES_ROLLOUT != 'off'");
    expect(cache["continue-on-error"]).toBe(true);
    expect(cache.with.path).toBe(".cache/shirine-pages/snapshot.json");
    const prefix = cache.with["restore-keys"].trim();
    expect(prefix).toBe("shirine-pages-v1/${{ vars.PAGES_NAME || 'shirine' }}/");
    expect(cache.with.key).toBe(prefix + "${{ github.run_id }}-${{ github.run_attempt }}");
    const deploy = steps.findIndex((s: any) => s.run === "bun run deploy:client");
    expect(steps.indexOf(cache)).toBeLessThan(deploy);
    expect(steps[deploy].env.SHIRINE_PAGES_ROLLOUT).toContain("steps.pages-bundles.outcome == 'success'");
    expect(steps.findIndex((s: any) => s.run === "bun scripts/secure-r2.mjs")).toBeGreaterThan(deploy);
  });

  it("keeps Worker secrets and deployment credentials out of the client build", async () => {
    const { clientBuildEnvironment, publicApiEndpoint } = await import("../../scripts/deploy");
    const keys = ["JWT_SECRET", "SETUP_TOKEN", "ADMIN_PASSWORD", "ADMIN_USERNAME", "PUBLIC_R2_URL",
      "CF_TURNSTILE_SECRET", "CLOUDFLARE_API_TOKEN", "CF_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID",
      "ALLOWED_ORIGINS", "MANAGED_R2_ORIGIN", "D1_DATABASE_ID", "API_URL", "GITHUB_TOKEN", "GH_TOKEN"];
    const source = { ...Object.fromEntries(keys.map(key => [key, "private"])), PATH: "tools", TEMP: "local" };
    expect(clientBuildEnvironment(source, "/api")).toEqual({
      PATH: "tools", TEMP: "local", NODE_ENV: "production", ASTRO_TELEMETRY_DISABLED: "1", PUBLIC_API_URL: "",
    });
    expect(source.CLOUDFLARE_API_TOKEN).toBe("private");
    expect(publicApiEndpoint("https://backend.example.org/api/")).toBe("https://backend.example.org/api");
    for (const invalid of ["http://backend.example.org", "https://name:pass@backend.example.org",
      "https://backend.example.org?token=private", "https://backend.example.org/#secret", "wrong"]) {
      expect(() => publicApiEndpoint(invalid)).toThrow("PUBLIC_API_URL");
    }
    const deploy = readFileSync(deployScriptPath, "utf8");
    expect(deploy).not.toContain("GITHUB_OUTPUT");
    expect(deploy).not.toContain("writeFileSync(redirectsPath");
    expect(readFileSync(path.join(rootDir, "client/wrangler.toml"), "utf8")).toContain('binding = "SHIRINE_SERVER"');
  });

  it("verifies required Cloudflare resource bindings and environment wiring", () => {
    expect(existsSync(deployYmlPath)).toBe(true);
    const yml = readFileSync(deployYmlPath, "utf-8");

    expect(yml).not.toContain("outputs.api_url");
    expect(yml).toContain("bun install");

    // deploy-server job configuration
    expect(yml).toContain("deploy-server:");
    expect(yml).toContain("Deploy Backend to Cloudflare Workers");
    expect(yml).toContain("bun run deploy:server");
    expect(yml).toContain("CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}");
    expect(yml).toContain("CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}");
    expect(yml).toContain("DB_NAME: ${{ vars.DB_NAME || 'shirine-db' }}");
    expect(yml).toContain("WORKER_NAME: ${{ vars.WORKER_NAME || 'shirine-server' }}");
    expect(yml).toContain("R2_BUCKET_NAME: ${{ vars.R2_BUCKET_NAME || 'shirine-storage' }}");
    expect(yml).toContain("JWT_SECRET: ${{ secrets.JWT_SECRET }}");
    expect(yml).toContain("CF_TURNSTILE_SECRET: ${{ secrets.CF_TURNSTILE_SECRET }}");
    expect(yml).toContain("ADMIN_PASSWORD: ${{ secrets.ADMIN_PASSWORD }}");
    expect(yml).toContain("SETUP_TOKEN: ${{ secrets.SETUP_TOKEN }}");
    expect(yml).toContain("ALLOWED_ORIGINS: ${{ vars.ALLOWED_ORIGINS }}");
    expect(yml).toContain("D1_DATABASE_ID: ${{ secrets.D1_DATABASE_ID || vars.D1_DATABASE_ID }}");

    // deploy-client job configuration
    expect(yml).toContain("deploy-client:");
    expect(yml).toContain("Deploy Frontend to Cloudflare Pages");
    expect(yml).toContain("needs: deploy-server");
    expect(yml).toContain("bun run deploy:client");
    expect(yml).toContain("PUBLIC_API_URL: ${{ secrets.PUBLIC_API_URL || vars.PUBLIC_API_URL }}");
    expect(yml.match(/WORKER_NAME: \$\{\{ vars\.WORKER_NAME/g)?.length).toBe(2);
    expect(yml).toContain("PAGES_NAME: ${{ vars.PAGES_NAME || 'shirine' }}");

    // Verify fragile /usr/local/bin/npx wrangler-action was replaced with deterministic bun runner
    expect(yml).not.toContain("command: d1 execute");
    expect(yml).not.toContain("command: pages deploy");
  });

  it("verifies package.json scripts and root devDependencies", () => {
    const rootPkg = JSON.parse(readFileSync(rootPkgPath, "utf-8"));
    expect(rootPkg.scripts["deploy:server"]).toBe("bun run scripts/deploy.ts --server");
    expect(rootPkg.scripts["deploy:client"]).toBe("bun run scripts/deploy.ts --client");
    expect(rootPkg.scripts["deploy"]).toBe("bun run scripts/deploy.ts");
    expect(rootPkg.scripts["db:migrate:remote"]).toBe("bun run scripts/deploy.ts --migrate");

    // Root must have wrangler in devDependencies so bun wrangler runs locally
    expect(rootPkg.devDependencies.wrangler).toBeDefined();

    // Server package.json db:migrate:remote must include -y
    const serverPkg = JSON.parse(readFileSync(serverPkgPath, "utf-8"));
    expect(serverPkg.scripts["db:migrate:remote"]).toContain("-y");
  });

  it("verifies scripts/deploy.ts implements robust fallback and configuration updates", () => {
    expect(existsSync(deployScriptPath)).toBe(true);
    const deployTs = readFileSync(deployScriptPath, "utf-8");

    // Parity features
    expect(deployTs).toContain("prepareBackendConfig");
    expect(deployTs).toContain("migrateDatabase");
    expect(deployTs).toContain("deployServer");
    expect(deployTs).toContain("deployClient");
    expect(deployTs).toContain("d1");
    expect(deployTs).toContain("create");
    expect(deployTs).toContain("list");
    expect(deployTs).toContain("--json");
    expect(deployTs).toContain("-y");
    expect(deployTs).toContain("pages");
    expect(deployTs).toContain("project");
    expect(deployTs).toContain("create");
  });

  it("resolves only the bound R2 host without enabling public access", async () => {
    const { managedR2Origin } = await import("../../scripts/deploy");
    let calls = 0;
    const lookup = async (url: string, init: RequestInit) => {
      calls++;
      expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/test-account/r2/buckets/my-bucket/domains/managed");
      expect(init.method || "GET").toBe("GET");
      expect(init.redirect).toBe("error");
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer qa-token");
      return Response.json({ success: true, result: { enabled: false, domain: "pub-demo.r2.dev" } });
    };
    expect(await managedR2Origin("", "", "", lookup as any)).toBe("");
    expect(await managedR2Origin("test-account", "my-bucket", "qa-token", lookup as any)).toBe("https://pub-demo.r2.dev");
    expect(calls).toBe(1);
    const bad = async () => Response.json({ success: true, result: { domain: "pub-demo.r2.dev.example.org" } });
    await expect(managedR2Origin("a", "b", "t", bad as any)).rejects.toThrow("Invalid R2 domain");
    expect(readFileSync(wranglerJsoncPath, "utf-8")).not.toContain(".r2.dev");
  });

  it("verifies server/src/db/schema.sql is completely idempotent", () => {
    expect(existsSync(schemaSqlPath)).toBe(true);
    const sql = readFileSync(schemaSqlPath, "utf-8");

    // All tables must use IF NOT EXISTS
    const createTableStatements = sql.match(/CREATE TABLE (IF NOT EXISTS )?[a-zA-Z_]+/gi) || [];
    expect(createTableStatements.length).toBeGreaterThan(5);
    for (const stmt of createTableStatements) {
      expect(stmt.toUpperCase()).toContain("IF NOT EXISTS");
    }

    // All indexes must use IF NOT EXISTS
    const createIndexStatements = sql.match(/CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?[a-zA-Z_]+/gi) || [];
    expect(createIndexStatements.length).toBeGreaterThan(5);
    for (const stmt of createIndexStatements) {
      expect(stmt.toUpperCase()).toContain("IF NOT EXISTS");
    }
  });

  it("prepares Wrangler offline without touching the tracked template or real local config", () => {
    const dir = mkdtempSync(path.join(rootDir, ".test-deploy-"));
    try {
      const template = readFileSync(wranglerJsoncPath, "utf-8");
      mkdirSync(path.join(dir, "server"));
      const templatePath = path.join(dir, "server/wrangler.jsonc");
      writeFileSync(templatePath, template);
      const proc = Bun.spawnSync([process.execPath, deployScriptPath, "--prepare"], {
        cwd: dir,
        env: {
          ...process.env,
          D1_DATABASE_ID: "unit-test-d1-uuid-12345",
          JWT_SECRET: "not-for-config",
          PUBLIC_R2_URL: "https://history.example.org",
          R2_BUCKET_NAME: "my-bucket",
          CLOUDFLARE_API_TOKEN: "offline-test",
        },
      });
      expect(proc.exitCode).toBe(0);
      expect(readFileSync(templatePath, "utf-8")).toBe(template);
      const json = readFileSync(path.join(dir, "server/wrangler.json"), "utf-8");
      const config = JSON.parse(json);
      expect(config.d1_databases[0].database_id).toBe("unit-test-d1-uuid-12345");
      expect(config.r2_buckets[0].bucket_name).toBe("my-bucket");
      expect(config.vars.PUBLIC_R2_URL).toBe("https://history.example.org");
      expect(json).not.toContain("not-for-config");
      expect(json).not.toContain("offline-test");
      expect(proc.stdout.toString()).not.toContain("history.example.org");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("collects worker secrets and filters empty/default keys", async () => {
    const { collectWorkerSecrets } = await import("../../scripts/deploy");
    const mockEnv = {
      JWT_SECRET: "test-jwt-secret-xyz-12345",
      CF_TURNSTILE_SECRET: "0x4AAAAAAABBBBBBBB",
      ADMIN_PASSWORD: "super-secure-admin-pass",
      SETUP_TOKEN: "local-setup-token",
      ALLOWED_ORIGINS: "https://shirine.pages.dev",
      IRRELEVANT_VAR: "ignored",
    };

    const secrets = collectWorkerSecrets(mockEnv);
    expect(secrets.JWT_SECRET).toBe("test-jwt-secret-xyz-12345");
    expect(secrets.CF_TURNSTILE_SECRET).toBe("0x4AAAAAAABBBBBBBB");
    expect(secrets.ADMIN_PASSWORD).toBe("super-secure-admin-pass");
    expect(secrets.SETUP_TOKEN).toBe("local-setup-token");
    expect(secrets.ALLOWED_ORIGINS).toBe("https://shirine.pages.dev");
    expect((secrets as any).IRRELEVANT_VAR).toBeUndefined();

    // Default dev fallback secret must be excluded
    const fallbackEnv = {
      JWT_SECRET: "dev_fallback_jwt_secret_please_set_in_wrangler_secrets",
    };
    const emptySecrets = collectWorkerSecrets(fallbackEnv);
    expect(emptySecrets.JWT_SECRET).toBeUndefined();
  });

  it("verifies deployServer fails fast with actionable guidance if D1 UUID is unresolved placeholder", () => {
    // Run deployServer with CI=true and no credentials, ensuring it detects placeholder shirine-db-id
    const proc = Bun.spawnSync([process.execPath, "run", "scripts/deploy.ts", "--server"], {
      cwd: rootDir,
      env: {
        ...process.env,
        CI: "true",
        CLOUDFLARE_API_TOKEN: "",
        CF_API_TOKEN: "",
        D1_DATABASE_ID: "",
      },
    });

    // Should fail with exitCode 1 and explain missing token or unresolved D1 UUID
    expect(proc.exitCode).toBe(1);
    const combinedOutput = (proc.stdout?.toString() || "") + (proc.stderr?.toString() || "");
    expect(combinedOutput).toContain("CLOUDFLARE_API_TOKEN");
  });

  it("discovers missing legacy columns in one read and tolerates incompatible Wrangler output", async () => {
    const { columnMigrationPlan } = await import("../../scripts/deploy");
    const commands = [
      "ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
      "ALTER TABLE posts ADD COLUMN draft INTEGER NOT NULL DEFAULT 0;",
      "ALTER TABLE moments ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
    ];
    let calls = 0;
    const plan = columnMigrationPlan(commands, sql => {
      calls++;
      expect(sql).toBe('PRAGMA table_info("posts");\nPRAGMA table_info("moments");');
      return JSON.stringify([
        { success: true, results: [{ name: "pinned" }] },
        { success: true, results: [{ name: "draft" }] },
      ]);
    });
    expect(calls).toBe(1);
    expect(plan).toEqual(commands.slice(1));
    for (const output of ["", "[]", '[{"success":true,"results":[{"name":"pinned"}]}]', "[{},{}]"]) {
      expect(columnMigrationPlan(commands, () => output)).toEqual(commands);
    }
    expect(columnMigrationPlan(commands, () => JSON.stringify([0,1].map(() => ({
      success: true, results: [{ name: "draft" }, { name: "pinned" }],
    }))))).toEqual([]);
  });

  it("extracts JSON array resiliently from CLI output containing warnings and banners", async () => {
    const { extractJsonArray, stripJsonCommentsAndTrailingCommas } = await import("../../scripts/deploy");

    const noisyOutput = `
▲ [WARNING] The version of Wrangler you are using is now out-of-date.
  Run \`npm install --save-dev wrangler@4\` to update.

[
  {
    "uuid": "4c8f1e58-693c-4bc3-9580-f00e39527ec5",
    "name": "shirine-db",
    "created_at": "2024-11-01T00:00:00.000Z"
  }
]

🪵 Logs were written to wrangler.log
`;
    const parsed = extractJsonArray(noisyOutput);
    expect(parsed).not.toBeNull();
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed![0].name).toBe("shirine-db");
    expect(parsed![0].uuid).toBe("4c8f1e58-693c-4bc3-9580-f00e39527ec5");

    // Test comments and trailing commas stripping
    const jsoncWithTrailing = `
    {
      // Database binding
      "name": "shirine",
      /* Multi-line
         comment */
      "items": [1, 2, ],
      "nested": {
        "key": "val",
      },
    }
    `;
    const cleaned = stripJsonCommentsAndTrailingCommas(jsoncWithTrailing);
    expect(() => JSON.parse(cleaned)).not.toThrow();
    const cleanParsed = JSON.parse(cleaned);
    expect(cleanParsed.name).toBe("shirine");
    expect(cleanParsed.items).toEqual([1, 2]);
    expect(cleanParsed.nested.key).toBe("val");
  });
});

