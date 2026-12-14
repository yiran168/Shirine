# Environment variables

These entries match `.github/workflows/deploy.yml`. Configure them under **Settings → Secrets and variables → Actions** in the GitHub repository. For a new site, start with the [deployment guide](./guide/deploy).

## Secrets

| Name | Purpose |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Target Cloudflare account ID |
| `CLOUDFLARE_API_TOKEN` | Manages Workers, Pages, D1, R2 and the bucket's public access settings during deployment |
| `JWT_SECRET` | Signs sessions and media URLs and protects storage credentials. Generate at least 32 random characters for new installations. Keep the existing key on upgrades. |
| `SETUP_TOKEN` | Used at `/admin/` for the first superadmin on a site without deployment credentials. The production wizard requires this token. |
| `ADMIN_PASSWORD` | Optional. Manage the designated superadmin with deployment credentials and skip the wizard. Rotating this password invalidates that account's previous sessions. |
| `ADMIN_USERNAME` | Used with `ADMIN_PASSWORD`. Defaults to `admin`. Also accepted as a variable. |
| `CF_TURNSTILE_SECRET` | Optional. Overrides the secret stored in the admin panel. Set the public site key and enable Turnstile in the panel. |

The workflow syncs nonempty Worker secrets. When retiring a secret, check both the GitHub and Worker settings. Clearing a repository value alone leaves the existing Worker value in place. **Keep the existing `JWT_SECRET`** until you have a migration and recovery plan for encrypted credentials.

## Variables

| Name | Default and purpose |
| --- | --- |
| `WORKER_NAME` | `shirine-server`, target of the `SHIRINE_SERVER` binding on Pages |
| `PAGES_NAME` | `shirine`, the Pages project name. Check Cloudflare for the assigned domain. |
| `DB_NAME` | `shirine-db`, D1 database name |
| `D1_DATABASE_ID` | If omitted the deploy script looks up or creates a database. For an existing site verify that the ID matches `DB_NAME`. |
| `R2_BUCKET_NAME` | `shirine-storage`, bound as `STORAGE`. Use a dedicated bucket because the workflow disables its public domains. |
| `ALLOWED_ORIGINS` | Optional comma-separated origins with scheme, host and optional port. Omit paths and trailing slashes. |
| `PUBLIC_API_URL` | Empty by default. For an independent HTTP backend use an HTTPS base or `/api` URL without credentials, query or fragment. This value may appear in the client build. |
| `PUBLIC_R2_URL` | Empty by default. Only used to recognize and rewrite historical R2 links. Store any legacy origin in Secrets. Keep the bucket private. |

`D1_DATABASE_ID`, `PUBLIC_API_URL` and `PUBLIC_R2_URL` also accept same-name secrets. Keep credentials out of `PUBLIC_` values. Use the admin panel for additional S3 buckets, OAuth, email and SMS integrations.

## Local development

Run the [development commands](./guide/development) from the repository root. Optional development secrets belong in `server/.dev.vars`. Keep production credentials separate and leave this file out of Git.

[Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Migration](./guide/migration) · [Private media](./guide/comments-storage)
