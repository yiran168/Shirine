# Shirine upgrade and migration

Cloudflare Pages renders the site with Astro SSR and Svelte 5. A Worker stores posts, discussions, user accounts, points and settings in D1. Media is served through an R2 binding or private S3-compatible buckets.

## 1. Back up the site and check deployment targets

Back up D1 and record your current database ID, Worker name, Pages project and R2 bucket. Keep the existing `JWT_SECRET`. Changing this key without a migration would prevent the Worker from decrypting saved storage credentials.

Check the following under **Settings → Secrets and variables → Actions** in your GitHub repository. Keep tokens, passwords and real bucket domains out of the repository.

| Setting | Purpose |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Deploy resources and check public R2 access |
| `JWT_SECRET` | Use at least 32 random characters for new sites. Keep the same value when upgrading. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | For a deployment-managed owner, keep the existing superadmin username. Rotating the password requires signing in again. |
| `SETUP_TOKEN` | New sites without a managed administrator can initialize the owner at `/admin/`. Existing sites can skip setup. |
| `DB_NAME`, `D1_DATABASE_ID` | Identify the original database to avoid deploying to an empty one |
| `WORKER_NAME`, `PAGES_NAME`, `R2_BUCKET_NAME` | Use the current resource names in Actions variables |
| `PUBLIC_API_URL` | Optional HTTPS API endpoint. The default uses the same-origin proxy and service binding. |
| `PUBLIC_R2_URL` | Optional origin used for recognizing historical media URLs |
| `CF_TURNSTILE_SECRET` | Optional Turnstile secret. Configure the site key and enable verification in the dashboard. |

Owners using a deployment password sign in once after upgrading to the new session checks. Update that password in the deployment secrets. Readers and owners created with the setup form continue using their database passwords. Choose a different admin username if it belongs to an existing reader. A name match never promotes a reader.

## 2. Check media storage

The Worker uses the `STORAGE` binding in the `server/wrangler.jsonc` template. Use a dedicated private bucket. Move any unrelated public assets out first. After a successful deployment, the workflow disables and verifies both [r2.dev and custom domain access](https://developers.cloudflare.com/r2/buckets/public-buckets/) on the selected bucket.

The deployment script reads the bucket's historical origin from the [Cloudflare API](https://developers.cloudflare.com/api/r2/buckets/domains/managed/methods/get/). If older images used a custom domain, enter it in the historical R2 domain field in system settings. Browsers receive short-lived signed links on your own site. Changing the default bucket leaves existing objects in place. See [discussions, member-only sections and storage](./comments-storage) for S3 setup and upload destinations.

## 3. Deploy and migrate

Existing installations need the `users.workspace_access` column and the `discussion_reactions` table. The full deployment script adds both. Existing administrators keep manager access and members remain outside the dashboard. Review [staff access](./permissions) after upgrading. Existing comment likes stay separate from the new content likes.

The [AI workbench](./workbench) adds two nullable columns, `workbench_jobs.prepared_at` and `workbench_jobs.effect`. Deployment adds both and leaves unavailable details empty on existing records. Appearance presets use the private system settings table. The first published appearance change establishes a restore point. Deploy the API before the dashboard so single and batch image replacement work throughout the rollout.

Assigned reviews use a nullable `post_reviews.reviewer_id` column. The deployment checks and adds it automatically. Existing revisions stay unassigned and retain their text, status and feedback. Sign in as a manager and check **Awaiting my review** after upgrading.

Apply the new `schema.sql` before updating the Worker. The writing and review update adds working copies, post revisions, derived public search text and discussion moderation tables. Existing posts remain in Markdown. Revision history starts with the first edit after the upgrade. Direct comment publication remains the default. Check [writing and restore](./writing), [comment review](./comments-storage) and restricted content before reopening the site.

Keep the existing `JWT_SECRET`. Save older AI credentials again in the dashboard to encrypt them. Enter a new key when switching endpoints.

Push the tested revision to `main` and follow **Deploy Shirine** in GitHub Actions. The deployment resolves the D1 database, applies `server/src/db/schema.sql`, adds missing columns and runs one-time migrations. Running the schema file alone skips updates to older tables.

For a manual deployment, set the environment variables above and run these commands from the repository root.

```bash
bun install --frozen-lockfile
bun run check
bun test
bun run deploy
bun scripts/secure-r2.mjs
```

The final command disables public access on the named bucket. Check the name before running it. After upgrading, check the homepage, dashboard, existing images, music, restricted albums, comment permissions and upload destinations. A one-time migration replaces the legacy default hue of 315 or 320 with 240 and preserves other custom values.
