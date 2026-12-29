# Comments, member-only fragments and storage

The footer of each post, moment or album shows the number of likes and comments. Select the heart to like the original or undo your like. Open the comment count to load 20 comments at a time. Each comment has its own like button.

Reply directly below a message, insert emoji or add up to three HTTPS image URLs, one per line. Text is escaped. Select **View thread** to read one conversation in chronological order. **All comments** returns to the original position. Use a quoted reply to jump to the earlier comment and back, or copy a direct link to a message on any page.

Comments use the display name and avatar on your account. If the name is unset, your username is shown. Select your avatar above the comment box or beside one of your own comments to edit your name. You can also choose your name in the avatar menu and select **Edit display name**. The change applies to previous comments and reply references. Other tabs in the same browser update the name and avatar without clearing comment drafts. Public threads label new anonymous comments as **Guest** and keep older guest names.

Open **My account** for **My comments** and **Replies to me**. Entries link back to content you can still access. Signed-in authors can remove their own comments and preserve the replies.

Choose public commenting, signed-in commenting or comments off when creating a post, moment or album. The initial policy and the content are saved together. To change a published item's policy, use the editor or the Comments admin tab and save the comment setting. The Comments tab also supports pinning and deletion. Deletion removes text, images and identity while retaining a placeholder for replies. All reads and writes enforce the parent content's draft, login, points and password restrictions. Set **Comments and replies** independently in [Turnstile settings](./turnstile). Anonymous likes use a server-hashed IP identifier. Authenticated likes use the account ID.

You can paste a full image URL from this site. Shirine saves a relative media path and signs it when a reader opens the page. This also renews expired signatures on local media in older posts. The original post or album access rules still apply.

## Review and reply

Readers can open unread replies from their avatar and [subscribe to email](./webhook). Managers can use the [AI workbench](./workbench) for pending and published text comments. Workbench removals have a seven-day recovery period.

Use the comments shortcut beside a post, moment or album in the dashboard to open its conversation. Select a title in the inbox to open a conversation. **Back to groups** restores the previous filters.

The inbox defaults to immediate publication. You can review only guests or all non-administrator comments and replies. Reading access and each item's comment policy still apply. A pending submission is only available in the admin queue. Changing the mode leaves existing submissions in the queue.

1. Open **Comments** in the sidebar. Each post, moment and album has a separate group. Groups with unread messages come first. Filter by type, keyword or status, then select a title. Switch between published, pending and unanswered comments inside the group. The overview links directly to pending and unanswered groups.
2. Approve or reject pending submissions. Approval rechecks the thread policy, parent comment and account status. Ineligible submissions remain in the queue. Select up to 30 at a time.
3. Reply, pin, remove or mark a published message handled. Reopen it if needed. Mute a reader account for 1, 7 or 30 days, or end the mute early.
4. The optional [AI assistant](./writing) can draft a reply. Review what will be sent to the provider and check the result before posting manually.

### Unread messages

In **Unread**, each group previews its latest unread message. Opening the group turns on **Unread only**. Switch between **Published** and **Pending** to see the unread count and messages in each list. Select **Unread only** again to see the full history. Marking a group as read covers both lists up to the last refresh. Newer arrivals keep their unread badges.

The sidebar badge counts unread reader comments, both pending and published. Choose **Mark group as read** for one conversation or **Mark all as read** for the whole site. Each staff member has a separate read history. Marking a comment as read leaves moderation unchanged. Approving a comment preserves its read state. Old comments start as read on upgrade. Staff replies do not trigger unread alerts.

The dashboard checks for updates periodically while visible. Finish typing a reply before refreshing the conversation. Editors and managers can reply to an existing comment in the dashboard without a challenge. The public comment form still uses the configured verification setting.

### AI review

Configure a model in system settings. A manager can enable manual review or automatic review of new comments from the inbox. Automatic review uses the [workbench threshold](./workbench) to remove high-confidence spam, scams or abuse. You can restore those removals for seven days. Pending comments still need a human decision to publish.

Select **Review all pending with AI** to assess text submitted by the time you start, across all pages and filters. Open a group to review only that conversation. The button counts eligible comments. Only the comment text goes to the model. The review skips image-only comments and existing assessments for the active policy.

You can follow progress and stop after the current comment. Completed results are retained. Refresh to continue after an interruption or a daily limit reset. Changing the workbench policy invalidates earlier recommendations.

Managers can select **AI · Removal suggested** to filter groups or individual comments. Open a comment to see its classification and confidence. Select the filter again to return to the pending list. Batch review leaves approval and rejection to you.

Readers can sort by newest, oldest or popular, with pinned items first. A reply can jump to the original comment and back.

The browser loads external images directly with a `no-referrer` policy. Shirine cannot renew temporary links issued by another site. For images you own, upload them to the media library first and use the resulting site URL.

In the post editor, select text and use the member-only button. You can also put the markers on separate lines.

```markdown
Public text
::: login
Signed-in readers can see this fragment.
:::
Public text again
```

Guests never receive the fragment from post APIs or feeds. An unclosed block stays hidden to the end of the document. Code-fence examples are preserved. Managed images referenced only inside a member block also require a live login. Do not put private material in a public Git repository, title, cover, description or publicly accessible third-party asset.

Managers configure storage. Editors can select any writable R2 or S3 destination. Read-only staff can switch between buckets to browse files. Editors and read-only staff do not receive connection details or keys. If you change accounts in another tab, copy unsaved edits and refresh the dashboard before continuing.

Under System settings → Media storage, configure an R2 binding or named S3-compatible channels. Set the endpoint, bucket, region, credentials and addressing style, save, test connectivity and choose the default upload bucket. You can choose a destination for images in posts and standalone pages, moments, albums, covers, banners, profile images and music. A temporary selection is shared across the current admin session without changing the global default. Each batch keeps its original destination. In the media library the same picker controls browsing and uploading. Disabled channels remain available for browsing. Uploads stop if the chosen bucket is unavailable.

You can select files as soon as the library opens. When a duplicate check or batch recovery is needed, uploads wait for the complete bucket list. Retry if the list fails to load, or cancel the selection. Switching panels or buckets pauses a waiting selection. Return to the original bucket and choose **Resume upload**. New audio-only batches can start immediately.

Batch uploads show the current file and progress. To retry only the failed items, return to the original bucket and use the retry button. Pending files stay in memory until you refresh or sign out. If the connection dropped, refresh the list first to check whether the bucket already received the file.

Saving a media display name makes it searchable in the post, moment, page and music pickers. The original filename, storage key and published links stay unchanged. Review legacy browser-only names on the original device before syncing them.

Private thumbnails inherit access from their original image. Check the selected bucket and review usage after filtering for unreferenced files. Working copies, revisions and comments in the workbench recovery area may still use them.

Copying a file link in the library gives you a stable path for the editor. Previews and published pages use temporary links. A copied path does not give visitors direct access to your storage.

Choose **View usage** on a file to see the number of saved references and up to 25 examples. This includes posts, albums, moments, pages, comments, site settings, friends and user avatars. Drafts, unexpired working copies, post revisions and hidden albums count. A post that uses the same file in its cover and body counts once.

Replace references before deleting the old file. If references remain, confirm that you understand those links will stop working. A change in usage requires a new confirmation. If the check fails, retry it. Unsaved edits, custom links and usage on other sites may be missing from the report.

The media library counts bucket objects separately from built-in presets. Wait for the listing to finish before syncing presets. Repeat syncs skip matching copies in the selected bucket based on the object names generated by Shirine and the file sizes. Published links stay unchanged. Changing the default destination leaves existing objects in place. Back up your Worker's `JWT_SECRET` securely and migrate encrypted settings before rotating it. The original storage credentials cannot be decrypted with a different key.

Presets cover AWS S3, R2 S3, Backblaze B2, DigitalOcean Spaces, Wasabi, Tencent COS S3 and MinIO; custom services must support AWS Signature V4 and ListObjectsV2. Use the endpoint and region from the provider's console. The endpoint must be a public HTTPS origin. Credentials are encrypted and never echoed. Existing bucket addressing is immutable: add a new channel to migrate, retain old channels for published assets, and disable old uploads if needed.

Keep buckets private and use dedicated credentials with ListBucket, GetObject, PutObject and DeleteObject permissions. Visitors receive short-lived local media URLs; the server applies hotlink and content access checks before reading storage. This limits direct bucket exposure, but cannot stop an authorized viewer from downloading public images. External comment image URLs remain governed by their original host.

Reference: [CloudFlare-ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed/blob/main/functions/upload/index.js), [Cloudflare S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/). Automated protocol tests do not replace connectivity tests against your provider with your own credentials.

## Moderate beside the original

Expand the discussion on a post, moment or album. Managers can pin, mark as handled, restrict commenting or delete after reviewing the target. Open a comment in the admin panel to locate its thread in a new tab. The original reading position stays intact. Editors can reply. Pinning and muting require management access. Reader verification follows the site policy.

## Replace, import or clean up images

1. In the media library, open **Replace image**, select a writable R2 or S3 destination and choose the new image. Select individual records, a page or **Select all eligible**. Selections stay checked across pages. History, shared submissions and comments are read-only.
2. For multiple records, **Review selection** shows restricted locations and estimated space. Confirm after checking the list. Each record gets an independent file. A cover and photo in the same album share a copy. Original files, previous revisions and unselected locations stay intact.
   - Up to four locations are processed per batch. **Stop after batch** keeps completed changes. Retry pending items in this window. After a reload, select the file and locations again.
   - Concurrent edits or access changes cause the affected records to be skipped. Choose **Check again** and reselect them. If the connection drops, inspect the result first. Retrying against an older revision cannot overwrite later edits.
3. Import only HTTPS images you may use. The browser needs permission to read the source across origins. Upload an authorized local file if the source disallows this.
4. When leaving an editor, managers can check uploads made during the session. Keeping them is the default. Deletion requires a selection and another usage check.

Copies of public files may already be saved or cached. Use separate files for restricted content and keep the underlying storage private.
