# Release process

GitHub Actions deploys the blog from `main`. GitHub Pages hosts the documentation separately.

| Workflow | Trigger | Work |
| --- | --- | --- |
| CI | Push to `main` or a pull request targeting it | Source audit, types, all workspace builds, size checks and tests |
| Deploy Shirine | Push to `main` or manual run | Validation, D1 migrations, Worker deployment, secret sync, Cloudflare Pages deployment and R2 privacy verification |
| Deploy Docs to GitHub Pages | Changes to docs, the link checker or the docs workflow on `main`, or manual run | Build documentation, check internal links and publish the `gh-pages` branch |

## Before deployment

- Run the [local checks](./testing) and review the diff.
- Read the [migration notes](./migration). Back up D1 and check the database ID, dedicated bucket, target projects and existing secrets.
- Confirm the configuration any new features need. Leave unconfigured providers disabled.

## After deployment

1. Match the commit SHA to the Actions runs and check the frontend, backend and documentation results.
2. Open the homepage, a post, moments, albums and `/admin/`. Check `/api/health`, feeds and sitemaps.
3. Check admin sign-in and guest access. Confirm that old media still loads and direct public R2 access is off.

If a job fails, identify the last completed step. The database, Worker and frontend update sequentially, so earlier steps may have taken effect. Verify that any rollback is compatible with the current schema. Keep the database intact when retrying.

## Verify the running revision

The owner can open **Deployment status** in the overview. Compare commits and build times for Pages and the API. The size figures come from the release preflight. If commits differ, check both GitHub Actions jobs. Older releases and local builds may show unknown values.

Choose **Check again** to read key D1 tables and columns and test list access to R2 and the default S3 destination. Other S3 destinations remain unchecked. This check writes no files. Verify the private R2 access step of the deployment separately.
