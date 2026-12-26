# Local development

Use Git, Node.js and Bun. Local D1 and R2 simulation lets you try the blog before connecting Cloudflare. GitHub Actions currently uses Node.js 24 and Bun 1.4.5. Run these commands at the repository root.

## Start the API

```bash
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev:server
```

The second command creates tables in local D1. The API listens on `http://127.0.0.1:11498`. Check the [health endpoint](http://127.0.0.1:11498/api/health) to confirm the Worker is running.

## Start the blog and admin panel

Keep the API running and open a second terminal at the root.

```bash
bun run dev:client
```

Open the [homepage](http://127.0.0.1:4321/) and [admin panel](http://127.0.0.1:4321/admin/). An empty database starts the setup wizard. Only on a loopback address with no configured `SETUP_TOKEN` can you leave the installation token blank. Use a dedicated development account.

The frontend command sets `SHIRINE_LOCAL_API` to `1` and sends same-origin `/api` traffic to the local Worker. Both Worker development and local schema creation explicitly use `server/wrangler.jsonc` and local mode. Put optional development secrets in the Git-ignored `server/.dev.vars`. Keep production credentials, buckets and data separate.

## Module boundaries and regression checks

- Keep portable API contracts and pure data rules in `shared/`. Browser requests go through `client/src/services/api.ts`. Server rendering uses `client/src/services/ssr-api.ts` with a separate API binding and authentication context per request.
- Handle configuration requests in `server/src/routes/config/` and data access in `server/src/core/config/`. The dashboard reads menu and role definitions from `client/src/components/admin/admin-tabs.ts` and loads editors when first opened.
- Sign-in and the AI workspace use the small set of strings in `admin-entry.ts`. Call `loadAdminText` before rendering the dashboard or switching its language. Load albums, pages, members, friend links and taxonomy tools on demand. Use `latest-read.ts` for list requests so a slow response cannot overwrite a newer selection.
- `client/admin-styles.mjs` collects dashboard styles from server and browser imports in their original order. If a build tool changes how styles are processed, the generator keeps the full sheet and the render check stops deployment. If you add a source directory containing Tailwind classes, update `@source` in `client/src/styles/main.css`.
- Keep reading rules in `server/src/core/content-policy.ts`. Review `content-access.ts`, `post-visibility.ts` and `media-permissions.ts` together when changing them. The shared purchase handler in `content-purchase.ts` writes the receipt, balance and ledger entry in one D1 batch.
- Run `bun test test/tier2-boundaries` from the repository root to check list navigation, originals, thumbnails, link renewal, price changes, concurrent purchases and password combinations.
- Run `bun scripts/audit-source.mjs` to verify module boundaries. After building, run `node scripts/check-pages-render.mjs` to compare guest and authorized HTML, check deferred imports and enforce the dashboard size budget.

## Troubleshooting and builds

- `/api/auth/setup/status` reports the initialization state. If the login screen cannot read configuration, check both processes and confirm that this endpoint returns JSON.
- `bun run dev:docs` previews the documentation at the address printed in the terminal.
- Stop the development servers before running [tests and builds](./testing). `bun run build` packages the Worker, frontend and docs locally without deploying.

[Environment variables](../env) · [Deploy](./deploy) · [Local Worker secrets](https://developers.cloudflare.com/workers/development-testing/environment-variables/)
