# Cloudflare capacity and usage

Check the production files before deploying. After launch, use the Cloudflare dashboard to track requests, CPU, data and storage. Other sites in your account can use some of the same daily allowances.

## Check a release

Install the project dependencies and run both commands at the repository root. The second command checks the files produced by the first.

```sh
bun run build
bun run check:cloudflare
```

| Resource | Free plan reference | What to check |
| --- | --- | --- |
| [Pages assets](https://developers.cloudflare.com/pages/platform/limits/) | 20,000 files, 25 MiB each | Check `staticFiles` and `largestAsset`. Keep larger audio and images in the private library. |
| [Worker modules](https://developers.cloudflare.com/workers/platform/limits/) | 64 MiB uncompressed per Worker | Add all executable modules for each Worker. The site renderer and the API are separate. |
| [Pages routes](https://developers.cloudflare.com/pages/functions/routing/) | 100 include and exclude rules combined, up to 100 characters each | Group common paths while preserving routing for assets and the API. |
| [D1](https://developers.cloudflare.com/d1/platform/limits/) | 500 MB per database, 50 queries per Worker invocation | A SQL statement can contain up to 100,000 bytes and 100 parameters. A single row is limited to 2,000,000 bytes. |

The static asset total helps track growth. The 25 MiB limit applies to individual files. Repository history, tests, dependencies and the separate GitHub Pages documentation stay outside the blog upload. Worker gzip sizes describe transfer size. Cloudflare measures the [uncompressed modules](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/) for deployment.

The command also runs the packaged API in the local Workers runtime. An isolated D1 database and simulated providers exercise AI review, private S3 audio uploads, sign-in checks and batch notifications. It leaves your live database untouched and sends no real messages. Verify each provider separately with your production configuration.

GitHub builds also test asset references, routes, headers, redirects, database migrations and rendered pages. The deployment script checks the corresponding output and Worker variables before uploading. See the [deployment guide](./deploy) for repository settings.

## Monitor a live site

- **Dashboard** shows owners and managers the [database size returned by D1](https://developers.cloudflare.com/d1/worker-api/return-object/) with the latest statistics query. It uses 500 MB as a Free plan reference and displays a warning at 400 MB. Check your current plan if it differs.
- **Workers and Pages** report errors, requests, CPU and memory. Workers Free allows 100,000 requests a day with 10 ms of CPU time per HTTP request. Waiting for a network response is separate from execution time. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- **D1** also counts [rows read and written](https://developers.cloudflare.com/d1/platform/pricing/). The Free plan includes five million rows read and 100,000 rows written per day. Traffic, indexes and background work affect actual usage. Back up your data before clearing old entries.
- **Media library** accepts images up to 10 MiB and audio up to 50 MiB. Large audio streams to the selected private bucket. Check storage and operation charges in [R2 pricing](https://developers.cloudflare.com/r2/pricing/) or your S3 provider's bill. Keep buckets private and use [site media links](./comments-storage).

## When usage grows

Move embedded images to the library and split oversized articles into chapters. Lists and feeds load in batches. Follow the [pagination fields](./api) in custom clients. A file reused across many entries may require multiple permission checks. If a request cannot finish checking every reference within its query budget, the file stays unavailable. Review logs and reduce repeated references while retaining the access checks.
