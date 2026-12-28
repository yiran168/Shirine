# Publishing and reading history

Open **Publishing** in the admin panel. Editors can schedule drafts, curate series and check articles. Managers can also restore content, inspect changes, configure alerts and import backups. On a phone, the overview has shortcuts to write a moment, write a post and handle comments.

## Write and publish

1. Open a post or moment. Use the find tool or press `Ctrl+F` or `⌘F` in the editor. Enter moves forward and `Shift+Enter` moves back. Searching is case sensitive and includes Markdown syntax and links. Matching opens source mode. Replace all requires confirmation and can be undone.
2. Set a writing goal to see progress beside the word count and estimated reading time. Goals are local to this browser and editor type. Set a goal to zero to remove it.
3. Check empty text, missing covers, broken internal links, missing objects and access conflicts before publishing. Start a members-only block with `::: login` on its own line and close it with `:::` on another line. Give private media an independent copy in a private bucket. External image checks are optional. A cross-origin restriction can make a result inconclusive.
4. Changing a post address preserves its earlier slug, aliases and permalinks. Readers following old links still have to meet the current access requirements.

## Schedule drafts

Save a post or moment as a draft, then open **Publishing → Scheduling**. Select a future time in your device’s local time zone, up to 366 days ahead. Review the draft and confirm. You can reschedule or cancel. Editing the draft pauses its schedule until you check and schedule it again. A person who loses editing access can no longer run their scheduled publication.

If verification is temporarily unavailable, select **Check again**. Your selected time stays in the form. The server checks the body, post title and members-only markers both when scheduling and when the entry is due. If a queued draft fails these checks, you can fix and reschedule it or cancel the schedule. After a list request fails, select **Load more** again to retry without refreshing the page.

Scheduling also checks the photo list and video positions in each moment. If those records cannot be read, the schedule pauses and the draft keeps its original attachments. Export a [backup](#backup-and-restore) before repairing the records, then schedule the draft again. Changing only a category or tag, or saving legacy photos unchanged, does not notify followers.

The API Worker checks for due drafts every minute and handles up to eight at a time. The browser can be closed. When deploying independently, check `triggers.crons` in `server/wrangler.jsonc` and verify the trigger in the Cloudflare dashboard. If a job fails, review **Alerts**, the saved draft and the editor’s permissions.

## Series and subscriptions

Under **Series**, enter a title and summary and add posts in reading order. Each post can belong to one series. On a post, expand the series to see the directory and previous and next links. Only published entries appear. Login, passwords and point unlocks still apply.

Sign in and open the account panel from your avatar.

- Save a post, moment or album to a new or existing folder. Select its saved icon again to move or remove it.
- **Continue reading** remembers your place in long posts. Select a title in this list to resume, or use the percentage button when opening a post from another link. For restricted posts, progress tracking and scrolling start only after you gain access and the text appears. You can clear individual positions or disable tracking in this browser.
- **Subscriptions** can include new and revised posts and site moments. Follow individual posts and series on the post page. The avatar indicates unread updates. Open **Updates** to read or mark them all read. Adding, removing or replacing a video on a published moment also triggers an in-site alert. Revisions of the same post or moment are grouped.
- Reader accounts can inspect **Unlocked** and **Points history** for accessible purchases, spending, daily check-ins, adjustments and balances. Staff accounts do not spend points.

If you switch accounts in another tab, the old page may tell you that access requirements have changed. That attempt costs no points. Refresh the page and check the account and price before confirming again.

## Trash and change history

Posts, moments, albums and pages can be recovered in **Trash** within 30 days. Check the title, deadline, comments and unlocks, then choose **Restore draft**. Review and publish it when ready. While an item is in Trash, its content is hidden from readers and its comments are excluded from moderation tasks. Restoring the original ID preserves its photos, comments and unlocks. The Worker cleans up expired entries in batches.

Expand an entry in the **Change log** to compare recorded values such as titles, categories, tags, point costs and publication times. Entries are kept for 90 days. Text and media are represented by length and a short fingerprint. Passwords are masked. To recover a post’s text, use [revision history](./writing).

## Interrupted uploads and duplicate images

Select R2 or an S3-compatible bucket in the [media library](./comments-storage). Images can be up to 10 MiB and audio up to 50 MiB. Supported browsers transfer files of 4 MiB and above in 4 MiB parts. Resume or retry the failed files in place. After closing a tab, reselect the original files within 24 hours using **the same account, browser and destination bucket**. Keep the browser’s site data until the transfer finishes. Batch transfers also remember completed files.

The duplicate filter groups identifiable images by content fingerprint and size. Library uploads skip detected duplicates by default. For different access rules, opt to save independent copies and give each document its own object. Inspect the list of affected posts, albums, drafts and other references before deleting a file. Deleted storage objects cannot be recovered from content Trash.

**Check schedules before deleting media.** The list identifies trashed, paused and scheduled entries. If an entry was published, rescheduled or restored after inspection, review the updated list again. Confirming deletion first pauses all active schedules that reference the file. Drafts and original times are kept. Even if storage cannot confirm deletion, check the file, replace or remove broken references and reschedule under **Scheduling**.

## Backup and restore

1. Open **Backup & restore**. Optionally include R2 and S3 inventory, export and keep all JSON volumes. Each volume is limited to 128 MiB. If any bucket is incomplete, check the connection and export again. Store the files securely because they can contain restricted text.
2. Exports cover posts, moments, albums with photo metadata, pages and series. Back up D1 and the original bucket objects separately. Exports omit media bytes, accounts, passwords, comment bodies, points history, unlock receipts and Trash. Read the [migration guide](./migration) before moving a site.
3. For cross-site recovery, copy media first, preserving bucket IDs and object keys. Select trusted volumes one at a time and run the preview. Existing IDs, conflicting routes and conflicts with live media are skipped. Set fresh access passwords when prompted. Import posts before series.
4. Select records and confirm. New entries retain their original IDs and available dates and start as drafts. Each record is committed separately, with an album and its photos kept together. After an interruption, repeat the preview to skip existing records. Series only link to drafts matching both ID and slug.

## Alerts and AI maintenance

**Alerts** records incidents on site by default. For email, [configure notification delivery](./email) and verify your address. For Feishu, configure the site bot. Email subscriptions are per manager. Feishu is site-wide. Incidents in the same category are grouped for 30 minutes. Messages contain troubleshooting advice and omit object addresses. Check delivery status in the panel.

**AI maintenance** filters stale posts, possible duplicates and reader questions. Local checks work without a model. Choose to check up to 25 public external links from the browser. Cross-origin restrictions produce an inconclusive result. Restricted posts only receive local checks. For public posts, review the excerpt, questions and destination model, then confirm before generating suggestions and FAQs. Edit the supplement and save a personal working copy. Existing working copies are protected. Compare changes in the editor before publishing. See the [AI workbench](./workbench) for automatic moderation permissions.
