# Content checks, reader tools and system jobs

## Where to start

| Location | Actions |
| --- | --- |
| Admin search or Ctrl / ⌘ + K | Find content by title or ID and indexed media by original or display name. Open comments, accounts and individual settings within your access level. |
| Content operations → 内容巡检 | Check resources and visibility, schedule reviews and withdrawals, configure site health. |
| Content operations → AI 知识库 | Select public sources, review proposals and translations, configure models and monthly estimates. |
| Content operations → 系统任务 | Inspect tasks, failures, friend links, cloud usage, media copies and the most recent backup. |
| Article editor | Save templates and snippets, link articles, reuse public text, share a saved draft and resolve edit conflicts. |
| Article reading tools | Focus mode, highlights, private notes, paragraph discussions, corrections, polls, changes and approved translations. |
| Avatar menu | Inbox, reading history, sessions and account security. |

Check [workspace permissions](./permissions) if controls are missing. Analytics, weekly AI jobs, maintenance and external backups require explicit activation.

## Writing and reading

- In 内容巡检, open a published post or album and choose the guest, signed-in or purchased view. The read-only frame uses the public detail template with scripts and forms disabled. Purchases and password checks are simulated separately. No points or unlocks change.
- Run checks on demand or enable one background check every five minutes. Albums are inspected in resumable batches of 18 photos. Review all references before replacing an image. Open the editor to resolve ambiguous names.
- Due reviews appear in admin. Scheduled withdrawal turns the selected item into a draft. If it changes, check the schedule again. Private recovery drafts of albums and pages expire after 30 days. Restoring keeps current passwords, visibility and publication status.
- Reusable public blocks hold plain text. Editing one can affect multiple posts. Resolve overlapping edits section by section. A draft review link grants a limited number of text previews until expiry. You can set an access code. Changes to the source, revocation or loss of management permissions invalidate the link. Type `[[` followed by a title in either source or visual mode. Select an entry and press Enter to insert a link. Backlinks follow current public references. Link suggestions and explicit AI requests are separate actions.
- Batch processing re-encodes images in the browser. Adjust format, size, quality and watermark before upload. Review the result before replacing any files.
- Select text to save a private note, suggest a correction or discuss a paragraph. Discussion permissions still apply. Clear or disable history in the personal menu. Follow a paragraph quote back to its location. Before accepting a correction, the server checks the source version and a unique match in public plain text. Review ambiguous changes in the editor.
- Local comparison stores paragraph fingerprints. Signed-in readers can also save one snapshot of public text per article and compare it across devices. Each account can keep up to 100 articles, with a 400,000-byte source limit per article. You can remove the saved copy. Restricted sections are excluded from this feature.
- Cards enter by row and article sections rise into view once. The system reduced-motion preference disables the effect.

## Account security

Staff using local passwords can enroll an [authenticator](https://github.com/hectorm/otpauth). Keep all eight one-use recovery codes offline. Enabling or disabling the factor invalidates existing sessions. Sign back in to add a [passkey](https://simplewebauthn.dev/docs/packages/server) on your normal HTTPS domain. Keep your authenticator and codes when switching domains. Revoke other sessions in the device list. Accounts with a second factor must use local sign-in. New devices, repeated logins and changes in sign-in method appear in the device list and inbox. Mark recognized activity as read or revoke an unfamiliar session.

## AI and budget

Configure the provider first. For questions, link suggestions and reviews, select sources or let the service match up to five public posts to your question. Verify the excerpts against their sources. Posts with member sections or unresolved blocks are excluded. Select one post per translation. Text over 6,000 characters uses several calls. A draft is saved only after every part succeeds and sources still match. Translations require approval and disappear when the original changes.

For [vision input](https://developers.openai.com/api/docs/guides/images-vision/), select up to six local images. With consent, the browser sends re-encoded thumbnails individually for alt text, file names, captions and album descriptions. Each image and translation segment uses a separate call.

Task-specific models use the same endpoint. Suggestions can fall back to another model. Management actions use the model authorized in the [workbench](./workbench). Weeks start Monday in UTC+8. At 23 minutes past each hour the scheduler can pick one pending weekly task. Comment summaries send public comment excerpts. Review the results before using them.

Monthly estimates reset on UTC month boundaries. Zero means unlimited. Set a positive USD rate per million estimated units before enabling a cap. Each reservation includes UTF-8 input bytes, the output ceiling, 128 overhead units and 1600 extra units for a thumbnail. Failed attempts and retries count. Check the provider invoice for actual charges. The usage panel groups provider-reported tokens and explicit USD charges by day, task and model. Unreported values remain unknown. The [OpenAI streaming usage option](https://developers.openai.com/api/reference/resources/chat) requests final totals. An interrupted stream may omit them.

## Site health and operations

Update your privacy notice before enabling performance, search or media reports. Page metrics respect DNT and GPC. Common sensitive search formats are filtered. Disabling a report clears its data. The mascot can keep the original model, always use a light version or switch after 9.5 seconds. A media rate limit of 0 disables throttling. Owner-activated maintenance returns 503 for public pages. Admin and API routes stay accessible. Use `/admin/` to turn it off. Continue to enforce content permissions. Media reports separate successful requests, denials and failures without showing storage origins.

Use 系统任务 to follow uploads, cancel your own unfinished uploads and retry failed reports or publications. Recheck schedules after editorial or media changes. Optional recurring link checks inspect accepted sites, avatars and changes in page titles. Review skipped links manually.

Migrate up to 10 objects per batch, up to 1 GiB each. Files over 16 MiB use 8 MiB parts and require range reads, stable ETags and multipart uploads. Resume interrupted work, verify the copy, then switch manually. Access rules and URLs stay in place. Keep the original for rollback. Copies, verification and retention may incur request, transfer and storage charges.

To collect cloud metrics, add a read-only analytics token as the GitHub Actions secret `ANALYTICS_TOKEN`. Deployment reuses `CLOUDFLARE_ACCOUNT_ID`, `WORKER_NAME` and `D1_DATABASE_ID`. Optionally set the variable `ANALYTICS_BUCKET`. Redeploy and configure thresholds in system jobs. Usage comes from [Workers](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/), [D1](https://developers.cloudflare.com/d1/observability/metrics-analytics/) and [R2](https://developers.cloudflare.com/r2/platform/metrics-analytics/) analytics by UTC day.

## Encrypted backup and isolated verification

Use a separate private destination and independent credentials. The workflow only runs on main with the variable `SNAPSHOT_ENABLED` set to `true`. Configure the following before enabling it.

1. Save `CLOUDFLARE_ACCOUNT_ID` and a dedicated `SNAPSHOT_TOKEN` with D1 edit access as GitHub Actions secrets. Set `D1_DATABASE_ID` as a secret or variable. Review [D1 export behavior](https://developers.cloudflare.com/d1/best-practices/import-export-data/) and choose a quiet window.
2. Generate 32 random bytes securely. Store their Base64 representation as `SNAPSHOT_KEY`. Keep an offline copy. Losing this key makes the archives unreadable.
3. Save a JSON array of read-only sources as `SNAPSHOT_SOURCES`. Each id must be unique. Only listed buckets are included. Keep external media separately. Replace all placeholders in this example.

```json
[{"id":"r2","endpoint":"https://example.r2.cloudflarestorage.com","bucket":"source","accessKeyId":"read-id","secretAccessKey":"read-key","region":"auto"}]
```

4. Save a single JSON object of the same shape without id as `SNAPSHOT_DESTINATION`. Use a different bucket name and access key from every source. Grant list, read, write and delete only on that destination. The variable `SNAPSHOT_DAYS` defaults to 30 and accepts 7 through 3650.
5. Open Actions → Shirine private backup. Leave archive empty for the first run. Record the verified archive name from the log. Run again with that name to check decryption, SQLite integrity, foreign keys and media hashes in isolation. Verification uses an in-memory database and never overwrites production. The daily trigger runs at 19:41 UTC, subject to runner availability.

Database and media are read sequentially. Pause writes during the backup window when a consistent snapshot is essential. Verify archives and keys in isolation before planning a manual restore.
