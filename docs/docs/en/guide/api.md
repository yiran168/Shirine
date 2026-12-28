# API overview

The browser uses the blog's same-origin `/api` routes. Most endpoints return JSON. Media responses stream bytes. OAuth callbacks complete browser authorization. The web client sends `X-Shirine-Session: cookie` for an HttpOnly session.

## Accounts

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | API health |
| `GET /api/auth/setup/status` | Check first-run setup state |
| `POST /api/auth/setup/admin` | Complete an authorized initial setup |
| `POST /api/auth/register`, `POST /api/auth/login` | Create a reader account or sign in |
| `GET /api/auth/me`, `POST /api/auth/logout` | Read the current account or sign out |
| `GET /api/auth/oauth/providers` | List enabled third-party providers |
| `POST /api/user/checkin`, `GET /api/user/history` | Reader check-in and history |
| `GET /api/user/profile`, `PUT /api/user/profile` | Read or update the signed-in account. The display name in `nickname` must be a single line of 1 to 64 characters. Optional `expectedUserId` checks the current account. A mismatch returns HTTP 409 with `PROFILE_ACCOUNT_CHANGED`. |

When [Allow registration](./admin#allow-registration) is off, `POST /api/auth/register`, `POST /api/auth/email/send` and `POST /api/auth/sms/send` return HTTP 403 with `REGISTRATION_CLOSED`. OAuth callbacks can sign in only previously linked accounts.

See [Turnstile](./turnstile), [OAuth](./oauth), [email](./email) and [phone signup](./sms) for the optional authorization steps.

## Workspace access

Staff responses include `workspaceAccess` with `read`, `edit` or `manage`. Members receive `null`. A manager can use `PUT /api/admin/users/:id/role` with `{"role":"admin","workspaceAccess":"edit","previous":"read"}`. Send `{"role":"user"}` to remove dashboard access. Only the owner can grant or remove management access. A stale `previous` returns `409`. Successful changes invalidate the target account's sessions.

[Read-only access](./permissions) includes content, media listings, the dashboard and comment lists. Editors may also publish, upload, change discussion policies and reply. Management is required for deletion of site content, configuration, user administration and moderation actions.

## Content and media

- `GET /api/posts` accepts pagination and `view=metadata`. Read a post at `/api/posts/:slugOrId`. `/api/albums` and `/api/moments` list albums and moments. Restricted content requires the appropriate [access conditions](./permissions).
- Use `GET /api/posts/slug/:slug` to resolve numeric post slugs before IDs. Album details and unlocks also prefer slugs. For a known album ID, use `GET /api/albums/1?by=id`, `POST /api/albums/1/unlock?by=id` and `POST /api/albums/1/password/verify?by=id`. Updates and deletions require an ID.
- The same `?by=id` option applies to post details, unlocks and password checks. If the post was deleted after the reader opened it, `POST /api/posts/1/unlock?by=id` stops without charging for another post that uses the slug `1`.
- Send the displayed price as `cost` on unlock requests, for example `POST /api/posts/1/unlock?by=id&cost=5` or `POST /api/albums/1/unlock?by=id&cost=5`. For new purchases, a changed price or a switch away from points returns `409` with `ACCESS_CHANGED` and spends no points. Fetch the details again and ask the reader to confirm. Existing purchases incur no second charge. Older clients that omit `cost` use the current server price.
- Album writes accept boolean `draft` and `hidden` fields and a `tags` array of strings. Drafts are admin-only. Hidden albums stay out of public lists and the sitemap while direct links follow the album's access rules.
- A locked album returns empty `cover` and `coverFocus` fields, omits `coverThumbnail`, and keeps `photoCount`. Its detail response has an empty photo list. A locked post clears `image` and `coverFocus`. Use only the cover supplied after all requirements are met. Do not substitute a first photo or a cached URL.
- Post and album lists and details distinguish a saved purchase (`isPurchased`) from current access (`isUnlocked`). Use only `isUnlocked` to decide whether to show the content and discussion. If a returning buyer sees `password_required`, verify the password again without charging points. Omit `password` on edits to keep the current password. Access passwords can be up to 128 characters and point costs must be nonnegative integers.
- `GET /api/config/site` and `GET /api/config/system` return site and public system settings. Administrative configuration requires an admin session.
- `GET /api/config/system` exposes `registrationEnabled`, `turnstileEnabled` for sign-in and registration, and `commentTurnstileEnabled` for comments and replies. Send only the changed booleans to `PUT /api/config/system`. The write field for sign-in verification is `turnstileEnable` without the trailing d. The other two field names are unchanged.
- Administrators can send `{"cursorEffect":{"enabled":true,"style":"stars","intensity":40}}` to `PUT /api/config/site`. Supported styles are `white`, `theme`, `stars`, `ripple` and `fireflies`. Intensity is an integer from 1 through 100. Invalid settings return `400 INVALID_CURSOR_EFFECT`. The public response contains the site default. Personal reader and dashboard choices stay in the browser.
- When changing the site default, include the last known `cursorEffect` object as `previousCursorEffect`. If another window saved a different effect, the server returns `409 CURSOR_CONFLICT` with the current default in `current` before writing any fields. Ask the administrator which effect to keep, then use the latest value for comparison. Omit both objects when editing unrelated fields.
- For Live2D, the public response includes the current `live2dModel` address, quotes, language and visibility switches. Only `GET /api/config/system/admin` returns the `live2dModels` library. With `PUT /api/config/system`, send only the fields you need to change, such as `{"live2dAdminEnable":false}`. Each library entry needs a `name` and a unique JSON manifest `url`. An invalid path or library returns `400 INVALID_MASCOT` before any settings in that request are written. Use public model addresses without storage credentials or signed tokens. See [Live2D settings](./live2d).
- `GET /api/storage` distinguishes account permission (`canUpload`) from bucket availability (`r2Available`). Each S3 destination reports `channels[].canUpload` based on permissions, enabled state and credential availability. Editors can select writable destinations. Read-only staff can browse. Neither receives endpoint URLs, regions or credentials. The server authorizes every write.
- `GET /api/storage` and `PUT /api/storage` manage private storage destinations. Use `POST /api/storage/:id/test` to check listing access.
- `POST /api/upload` accepts multipart fields `file` and optional `storage`. List files with `GET /api/upload` using `storage` and `cursor`. Use the returned signed `/api/blob/` URL when displaying a file. The Worker also checks the file's content permissions.

- Administrators can inspect a file with `GET /api/upload/references?key=…`. Supply the complete key from the listing. The report includes a count, up to 25 examples and a revision for the current set of references.
- Use `DELETE /api/upload/:key` with the URL-encoded key. When references exist, review the report and pass `?confirmedReferences=` with its revision only after explicit confirmation. An unconfirmed or changed set of references returns `409 MEDIA_IN_USE` and an updated report.

### Replace an image

Managers can call `GET /api/upload/replacement` with `key` and `page`. The response includes `targets`, `total`, `more` and `snapshot`. Check the snapshot across pages and only select targets with a `revision`.

Post multipart fields `file`, `original`, `storage` and `references` to the same path. Encode `references` as a JSON array of one to four distinct records with `kind`, `id` and `revision`. Check each `results[].status` for `updated`, `changed` or `failed`. Older clients may still send a single `reference` instead.

## Page configuration and collections

Managers can read private `presets` and the site's `previous` appearance with `GET /api/config/appearance`. Use `PUT` on the same path with `action: "save"`, `name` and `settings` to create one of up to ten personal presets. Send `action: "remove"` and `id` to delete a preset.

The allowed fields in `settings` are `themeHue`, `topAppBarAlign`, `liquidGlassMode`, `cursorEffect` and `readingLayout`. Older presets without a layout inherit theme defaults. Publish changed fields through `PUT /api/config/site` with the original settings in `previousAppearance`. On `409 APPEARANCE_CONFLICT`, compare `current` before merging.

When sending `readingLayout`, provide all five fields. Each accepts `null` to inherit the theme. Use integers for `gap` (8–24 px), `radius` (0–32 px) and `opacity` (50–100%). Each array must list every widget in its column exactly once.

```json
{"gap":16,"radius":20,"opacity":85,"primary":["profile","music","announcement","categories","tags"],"secondary":["stats","calendar","toc"]}
```

Use `GET /api/config/site?view=layout` to read only public layout fields. Add one `section` for a page, such as `section=anime` or `section=friendApplyInfo`. The original unfiltered endpoint remains available. The `settings`, `navigation` and `friends` views require management access.

For a complete page, `GET /api/config/reader?section=anime&stats=1` returns `version: 1`, `layout`, `system`, `navigation` and `momentCount` under `data`. Omit `stats=1` to skip the count of published moments. Omit `section` to load the common layout alone. Invalid section or stats values return `400`. Send no visitor credentials for this public read. During a rolling update, the frontend can use the individual endpoints within the original request deadline.

Managers can use `GET /api/config/collections/:key` for `projects`, `devices`, `skills`, `compass`, `anime` and `timeline`. Read `data.items` and `data.version`, then send the edited `items` and original `version` in a `PUT` to the same URL. Keep the new version after each save. On `409 COLLECTION_CHANGED`, retain local edits and merge them with a fresh read. If a read returns `503`, retry before editing to avoid overwriting a stored list with defaults.

## Discussions

The discussion key combines the resource type and its numeric ID, such as `post:15`, `moment:8` or `album:3`. A new item can set `commentPolicy` to `public`, `login_required` or `off`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/discussions/:key` | List 20 comments per page. Pass a comment ID as `focus` to locate its page. The response includes the actual `page`. If the comment is absent from this thread, the requested page is used, defaulting to page 1. |
| `POST /api/discussions/:key` | Post text and optional images. Set `parentId` for a reply. Include `turnstileToken` when comment verification is enabled. Authors use their profile name or the guest label. The server ignores `name`. Optional `expectedAuthor` is your user ID or `null` for a guest. A session mismatch returns HTTP 409 with `DISCUSSION_ACCOUNT_CHANGED`. |
| `GET /api/discussions/:key?view=summary` | Read source metadata and `interaction` counts, policy and viewer state |
| `GET /api/moments?view=interactions` | Refresh accessible threads by moment key in one request |
| `PUT /api/discussions/:key/reaction` | Set `liked` on the original content. Repeating the same value is idempotent. |
| `DELETE /api/discussions/:key/comments/:id` | A signed-in author can remove their own comment and keep replies. Read-only staff cannot remove comments. |
| `GET /api/discussions/activity` | Pass `view=mine` or `view=replies`. Use the returned `cursor` as `before` for earlier entries. Access is checked again for each source. |
| `PUT /api/discussions/:key/likes/:id` | Set the boolean `liked` state |
| `GET` or `PUT /api/discussions/:key/policy` | Read the policy with workspace access. Changes require editor or manager access. |
| `GET /api/discussions/moderation` | Browse comments as staff. Pass `target=post:15` to select one conversation. With a target and `view=published` or `view=pending`, add `focus=unread` to filter before pagination. Managers can use `focus=flagged` for pending comments. |
| `PUT` or `DELETE /api/discussions/moderation/:id` | Change `pinned` or delete a message |
| `GET /api/discussions/moderation/summary` | Read the mode, inbox counts and badge. Pass `target` for group counts. Only managers receive `review.eligible` and `review.flagged` for eligible reviews and suggested removals. |
| `GET /api/discussions/moderation/groups` | Group by source. Use `view=sources`, `unread` or a moderation state. Supports `kind`, `q` and `page` with 18 groups per page. Managers can use `view=pending&focus=flagged` for suggested removals. |
| `GET /api/discussions/moderation/badge` | Get the caller's unread total, queue count and latest published and pending IDs. |
| `PUT /api/discussions/moderation/read` | Send `scope` (source key or `*`) plus the previously read `published` and `pending` IDs. Only affects the caller. |
| `POST /api/discussions/moderation/reply/:key` | Editors and managers reply to an existing comment using `expectedAuthor`, `parentId` and `content`. |
| `PUT /api/discussions/moderation/settings` | Set `mode` to `direct`, `guests` or `all` |
| `POST /api/discussions/moderation/batch` | Send 1 to 30 `ids` with `action` set to `approve`, `reject`, `handled`, `reopen` or `remove` |
| `GET /api/discussions/moderation/mutes` | List active account restrictions |
| `PUT /api/discussions/moderation/mutes/:id` | Set `days` for a user ID to 1, 7 or 30, or 0 to lift a mute |

Pass `conversation=<comment ID>` to read one conversation chronologically, with pagination and `focus`. The response keeps the full source count in `interaction.comments` and the conversation size in `total`.

Public comments support `sort=latest`, `oldest` or `popular` with `focus`. A published submission returns `201` and an ID. A queued submission returns `202` and `pending: true`. Filter the admin list with `kind`, `view`, `q` and `page`. Use pending IDs only for approvals and rejections.

[Comments and private storage](./comments-storage) covers visibility, moderation and provider setup.

## Writing and dashboard

Read-only accounts can view the overview and management lists. Search indexing requires management. Other writing tools require editor or manager access. See [Writing posts and moments](./writing).

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/stats?activity=1` | Totals, inbox, private draft shortcuts and 30 days of activity including content likes (`kind=likes`) |
| `GET /api/admin/writing/:tab` | Use `posts` or `moments`. Entries include drafts and exclude trash. Results use descending IDs. Pass the returned `before` to the next request until it is `null` |
| `GET /api/admin/writing/:tab?item=12` | Refresh a single entry. Remove the row only if the response echoes the same `item` and returns an empty `data` array. Omit `before` |
| `GET /api/admin/editor/document/:kind/:id` | Use `post` or `moment`. Load one editable revision by ID with its `editToken`. Unreadable attachments return `422 INVALID_ATTACHMENTS` and leave the original intact |
| `GET /api/admin/editor/labels/:kind` | Up to 500 categories and 12 frequent tags from live entries and drafts, excluding trash |
| `GET /api/admin/editor/draft/:slot` | Read your working copy. Use `new` or the post ID, `moment-new` or `moment-` plus a numeric moment ID |
| `PUT /api/admin/editor/draft/:slot` | Send `document` and `version`. Use an empty version on creation and then the last returned value |
| `DELETE /api/admin/editor/draft/:slot?version=…` | Remove that version of your working copy |
| `GET /api/admin/editor/history/:id` | List up to 10 previous post revisions |
| `GET /api/admin/editor/history/:id/:version` | Load a revision into the editor. Confirm and save through the post update route |
| `POST /api/admin/editor/search-index` | Index up to 12 unindexed public posts and return the `remaining` count. The dashboard calls this automatically |
| `GET /api/admin/ai/status` | Read model, endpoint, enabled status and key availability. Set `aiEnabled` to `false` in system settings to pause new requests while retaining the key |
| `POST /api/admin/ai/models` | Request the provider's model list |
| `POST /api/admin/ai/generate` | Send `prompt`, model and generation options. Supports JSON and streaming with `stream: true` |

For writing, publishing and backup operations, send the user ID shown when opening the workspace in `X-Shirine-Reader`. The server authenticates the current session. On `409 ACCESS_CHANGED`, stop the operation, preserve local changes and verify the account before retrying. Keep the ID fixed when loading storage settings, exporting an inventory, sending upload parts, renaming, replacing or deleting files.

For a saved moment, `POST /api/admin/editions/check` with `stored: true` reports `invalidAttachments` if the photo list or video positions cannot be read. Scheduling is blocked. An existing job that reaches its due time keeps the draft and sets `issue: "attachments"`. Sending only `draft: false` still checks the saved attachments.

When creating or updating posts and moments, add `?result=receipt` to receive only the saved `id` and, for posts, the `slug` in `data`. Omitting the parameter keeps the existing response format.

Send the current `editToken` when updating a post or moment. A version conflict on content or a working copy returns `409`. Keep local changes and merge after reloading. `GET /api/posts` allows up to 120 characters for `search`. Combine with `view=metadata` to match public body text, titles, visible descriptions, categories and tags.

For public search, send `public=1&view=metadata&snippets=1&filters=1` with `search` and optional `category`, `tag`, `page` and `pageSize`. To change the default relevance order, pass `sort=newest` or `sort=oldest`. The `searchFilters.categories` and `searchFilters.tags` counts cover keyword matches. The filtered count is `pagination.total`.

### Shared revisions

The base path is `/api/admin/editor/reviews/:id`, where `id` identifies the post.

- Use `GET` for the accessible revision and reviewer choices. Submit a `PUT` with `document`, `editToken`, `version` and optional `reviewerId`. The initial version is an empty string.
- The author or owner can `POST` to `/assign` with the current `version` and a new `reviewerId`. Pass `null` to clear the assignment. Use the returned version for future actions.
- The assigned manager can `POST` to `/return` with `version` and `note` or to `/approve` with `version` and `editToken`. Any manager can decide an unassigned revision. On `409 PRIVACY_CHECK`, inspect the changed member-only sections before deciding whether to send `confirmPrivacy: true`.

## Read batches and organize content

Start with `GET /api/posts?window=1&public=1&offset=0` for published posts. Add `view=metadata` to omit bodies. A window returns up to 100 full posts or 500 metadata entries. Large bodies reduce the batch size. Omitting `window=1` uses `page` and `pageSize`, with up to 10 full posts per page.

For the archive, calendar or related articles, use `GET /api/posts?window=1&public=1&view=metadata&projection=directory&offset=0`. This public directory includes titles, paths, dates, categories, tags, pin status and word counts. It omits covers, descriptions and access decisions. If the sidebar is already mounted, add `&words=0` to skip reading article bodies and omit the `words` field. A listing never grants access to the body. Search, category and tag queries keep their existing response.

For the first home page, pass the reader’s session to `GET /api/posts?window=1&public=1&view=metadata&projection=cards&cardStart=0&cardSize=8`. The start index is zero-based and the size can be 1 through 50. Use 8 and 8 for page two. With `words=0`, visible cards still have word counts. Keep the same range when following `nextOffset` through the directory.

- When `cards` is an array, `data` holds the directory. Match each card by post ID and use its permission flags. An empty array means the current batch contains no visible cards.
- Small sites and older Workers can return complete cards in `data` with no `cards` field. Omit `projection` to request the original listing. If a concurrent edit or a timestamp tie across batches leaves a missing card, read the original listing again. A directory entry alone never authorizes content.

The lists at `GET /api/moments`, `GET /api/albums` and `GET /api/pages` also support `offset`. Use the top-level `nextOffset` as the next request's offset until it is `null`. A short batch may have a continuation. Posts, moments and albums accept `public=1` for the reader view. For the first ten moments use `initial=1&public=1`. When there are more, `filters` can provide the total and filter choices. Use `GET /api/pages?view=navigation` for navigation.

For a category or tag change, send `taxonomyOnly: true`, the boolean `previousDraft` and one pair of fields to `PUT /api/posts/:id` or `PUT /api/moments/:id`. Use strings for `previousCategory` and `category`, or string arrays for `previousTags` and `tags`. Review remaining entries after a 409. Earlier successful updates remain saved.

## Accounts, notifications and media

| Route | Use |
| --- | --- |
| `GET /api/auth/security` | Password, verification and subscription options for the current account |
| `POST /api/auth/security/send`, `POST /api/auth/security/confirm` | Verify or recover with `purpose` set to `verify` or `reset` |
| `POST /api/auth/logout-all` | End the current account's sessions on all devices |
| `GET /api/discussions/activity?view=unread` | Read unread replies or add `badge=1` for the indicator |
| `GET`, `PUT /api/notifications` | Save `userId` and the booleans `replies`, `comments` and `friends` |
| `GET`, `PUT /api/notifications/bot` | Managers configure Feishu. Responses omit credentials |
| `GET /api/friends/mine`, `PUT /api/friends/:id/resubmit` | Read personal applications and resubmit returned ones |
| `PUT /api/upload/name` | Update `key`, `preset`, `previous` and `name` for a display name. Conflicts return 409 |
| `POST /api/upload/usage` | Managers check 1 to 30 `keys` in a single `storage` destination |

Larger audio can be streamed as the body of `POST /api/upload`. Supply the audio `Content-Type`, decimal byte count in `X-Shirine-Size`, an `encodeURIComponent`-encoded `X-Shirine-Filename` and the bucket ID in `X-Shirine-Storage`. Audio is limited to 50 MiB per file.

## AI workbench

Only owners and managers may call routes under `/api/admin/workbench`. Send JSON on writes. See [execution modes](./workbench).

| Relative route | Use |
| --- | --- |
| `GET /status`, `PUT /rules` | Read workbench status, version and daily usage or update execution settings |
| `GET /targets?kind=comment` | Search with optional `q` and `before` |
| `POST /review-pending` | Review a single queued text comment. Send the policy `version`, queue ID ceiling `through` and optional source `target`. If `more` is true, pass the returned `targetId` as `before` for the next request. |
| `POST /jobs` | Create an `article`, `moment`, `member`, `comment` or `queue` task |
| `GET /progress/:requestId` | Read the initiating manager's progress without prompts or article text. A missing task returns `data.task` set to `null` |
| `GET /jobs`, `GET /jobs/:id` | Filter by `kind`, `view` and `before`. Details can include the applied `effect` and `reversal` |
| `POST /jobs/:id/:action` | Use `approve`, `draft`, `cancel` or `restore`. To reverse eligible publication or account changes use `undo` with `{"confirm":true}` |

New tasks take the current policy `version`, a `direct` boolean and a `requestId` of 16 to 80 letters, digits, underscores or hyphens. Reuse this ID for retries of the same task. Writing takes `prompt` and `publish`. Moderation takes `targetId`. Account actions take `targetId`, `prompt`, `action` and `amount`. Check the returned job's `state` for `done` before reporting that an action was applied.
