# Changelog

Dates use Beijing time (UTC+8). Before updating a site, [review the migration guide](./migration), check the deployment target and back up D1.

## 2026-12-31 Navigation and page loading

- Fixed missed reads when navigating to posts, moments and albums. In-site navigation now picks up the latest [read counting](./admin) and registration settings.
- Page transitions reuse the theme, gallery and recovery scripts. A first visit to the blog or dashboard can retry a stalled main stylesheet once without reloading the page.
- Partial pages read the layout and storage configuration in one D1 batch. The media service still handles reader URLs. No database migration is required.

## 2026-12-30 Mascot, appearance and albums

- The [mascot](./live2d) preview can appear before the controls finish loading. Hiding a loaded character pauses drawing and keeps the model ready to resume.
- The reader palette now follows the wallpaper and texture settings in the admin panel. Changing the theme color requires fewer calculations.
- [Preflight checks](./publishing) flag external photos reused across albums. If access rules differ, upload a separate private image for restricted content.

## 2026-12-29 Page loading and the mascot

- Reader and admin pages reuse versioned stylesheets across visits. The `Server-Timing` header reports server rendering time separately from the network wait.
- On fast connections, [mascot](./live2d) textures can download alongside the main stylesheet. Hiding a character cancels unfinished prefetches. A loaded character can return immediately on the same page.

## 2026-12-27 Publishing and reading history

- [Publishing](./publishing) adds scheduling, series, maintenance, trash, activity history, alerts and backups. Deploy the API Worker, D1 schema and scheduled trigger together.
- The editor supports find and replace, writing goals and publication checks. Former post paths redirect to the current post. Mobile shortcuts open the editor and the comment queue.
- Readers can organize saved items, continue reading, follow updates and check purchases and points.
- The media library supports interrupted transfers, duplicate image detection and paginated reference checks before deletion.

## 2026-12-27 Page transitions and sign-in

- The progress line meets the midpoint of the portrait’s left edge. Each hop sends a ripple to the left that gradually settles in both navigation styles. Fast visits skip the animation. Reduced motion in the palette or your system shows a static bar.
- Browsing timeline events, projects, devices and skills no longer triggers an unsaved changes prompt when older records omit default values. You can switch sections freely after saving or undoing your edits.
- Both sign-in forms read the actual input values on submission, including silent browser autofill. Usernames take priority over conflicting email aliases in imported data. If multiple accounts share an email, sign in with a unique username.
- Signing back into an initialized site leaves deleted posts and content ownership alone. Deployment-managed administrators continue to use their current deployment credentials. See [sign-in troubleshooting](./deploy).

## 2026-12-27 Live2D loading

- [Live2D](./live2d) now schedules Mao and Hiyori expressions and motions according to the connection. Multiplexed connections can start more files together. Selecting Data Saver in the palette reduces concurrent prefetches.
- Switching models, retrying or closing a preview cancels pending prefetches. Returning to the same character quickly no longer lets late responses from a previous load replace the new result.

## 2026-12-27 First visits and the post archive

- The server fetches public settings and the post index in parallel. Navigation, the calendar and sidebar widgets reuse data within each request. The homepage only resolves covers, summaries and permissions for visible cards. The archive and category pages skip recounting words when the sidebar remains mounted.
- Category and tag links now open a filtered archive on the first render. The archive receives only titles, links, dates, categories and tags. Similar names no longer highlight multiple categories, an empty category stays distinct from one named “Uncategorized”, and a post with several tags counts once in the tag summary.
- The server checks account status and session revocation in one database query. Access changes and sign-outs take effect on the next request. Existing endpoints remain available and the database schema stays unchanged.

## 2026-12-27 Welcome animation and mixed playlists

- Direct visits, bookmarks and external links keep the welcome animation. Changing languages, returning from the admin panel, reloading and moving through browser history skip it. The server omits the illustration when it recognizes a same-origin navigation.
- Mixed playlists start with local audio and fetch the online list after half a second of playback. Leaving immediately or hitting an autoplay restriction avoids an early request. Opening the playlist still loads it right away.
- The sidebar, floating controls and music room share play, resume, pause and retry labels in the current language. Track navigation and lyrics controls follow the same language selection. After the browser blocks autoplay, the first play click in the music room no longer pauses the track again.

## 2026-12-27 Navigation and offline icons

- The desktop menu and mobile drawer use the same saved order, titles and icons. Opening a moment, filtering the archive or going back to a list keeps the right section highlighted. A page with the slug `github` keeps its own link alongside the external GitHub link.
- The reader loads translations for the current interface. Switching language keeps menus, search and the calendar in sync, even on an article written in another language.
- Moments, skills, devices, projects, the timeline and the directory now load only the additional icons used on the current page. Older phone, pin and Java icon names still work.
- The admin panel loads the navigation editor when you expand **Site navigation**. Collapsing the section or switching the admin language preserves unsaved groups and ordering on the current page.

## 2026-12-27 First paint and responsive images

- The blog and admin panel announce their main stylesheets in response headers. The [Live2D preview](./live2d) gets priority over large textures.
- The browser picks a built-in banner for the current screen width and pixel density. It skips hidden banners on mobile article pages and when banners are off.
- The music sidebar uses small cover images. Built-in banners and covers fall back to the original if a thumbnail fails. Media library files and external images keep their existing access rules.

## 2026-12-26 First visit and character controls

- The blog and admin panel group common scripts so the account menu can open sooner. Build checks limit initial script count and size.
- Drag, talk, scroll to the top or hide the [Live2D character](./live2d) as soon as the NOIR, Mao or Hiyori preview appears. Switching presets or retrying cancels pending preloads.

## 2026-12-26 Workbench, appearance presets and image replacement

- Check [AI workbench](./workbench) progress, cancel a task, filter by state and type, and compare applied changes with later reversals.
- Adjust card spacing, corners and opacity, and reorder each sidebar. Save [personal appearance presets](./admin) across devices, publish appearance separately and restore the previous site settings.
- [Replace images](./comments-storage) across pages, exclude individual records and retry unfinished batches. Concurrent edits are skipped.

## 2026-12-26 Search, moments and assigned reviews

- [Search results](./admin) support category and tag filters, chronological sorting and shareable pages.
- Return from a moment to the same filters and reading position. Share a direct link to an individual reply.
- [Shared revisions](./writing) support assignments and transfers. Open pending reviews or returned submissions from the overview. Previous revisions [stay unassigned](./migration).

## 2026-12-26 Publishing and collaboration

- Search prioritizes exact titles. Moments have individual links, a feed and support for mixing multiple videos with photos.
- [Review edits and cite sources](./writing), [moderate in context](./comments-storage) and [reverse eligible workbench actions](./workbench).
- Replace selected image references, import permitted images and review unused uploads. [Test notifications and check delivery attempts](./webhook).
- The [overview](./admin) includes performance by publication, with read counting off by default. The owner can [check deployed revisions](./release). Readers can choose data saver or open the music room from a track name.

## 2026-12-26 Navigation and feedback

- Fast visits skip the progress line. Slower visits show progress at the top of the page and hand it over when you pick a different destination.
- The account, language, theme and More menus support the arrow keys, Home, End and Escape. Closed menus and collapsed groups stay out of the tab order.
- Search waits for you to finish composing text with an input method. Resizing keeps your query, selection and results. On mobile, the results scroll independently above the keyboard.
- Album tiles and lists move shorter distances. Hearts pulse when the server confirms a like. Dashboard charts and filters keep their labels in place.
- System and palette settings for reduced motion apply to cards, menus, dialogs and selection indicators. The update preserves your glass and theme settings.

## 2026-12-26 Liquid glass

- [System settings](./admin) now offer a fourth style, **Liquid**, with rounded edges and interactive highlights on navigation and floating controls. Upgrading preserves the current selection.
- Saving a style updates open blog, dashboard, editor and AI workspace tabs in the same browser. Other settings tabs keep their local previews.

## 2026-12-23 Dashboard loading and points purchases

- Sign-in and the AI workspace use a small set of labels. The dashboard loads the selected language and opens albums, pages, members, friend links and bulk taxonomy tools on demand.
- Albums, pages, friend links, members and the storage picker support all four dashboard languages. Narrow lists keep actions in view. You can clear a page icon and open the last saved version while editing.
- When you change lists or search for members, only the latest request updates the results. If a language download fails, your form stays open with your unsaved changes.
- [Posts and albums](./permissions) share access rules. The unlock button checks the price you saw and asks you to refresh if it changed. Existing purchases remain valid. This update needs no database migration.

## 2026-12-21 Private previews and music buffering

- The server withholds covers, first photos and thumbnails for [restricted albums and posts](./permissions) until the reader meets the access requirements. Going back after signing out triggers another access check.
- The dashboard loads editors and management panels on demand. If another administrator changes the same collection before you save, the dashboard prompts you to review the changes.
- [Music playback](./admin) waits for the audio at the saved position. You can pause while it buffers and retry the same song after a failed transfer.

## 2026-12-21 Grouped comments and playback on return

- [Comment management](./comments-storage) groups messages by source. Staff have individual unread badges and can mark a group or the whole inbox as read. Editors and managers can reply from the dashboard without a challenge.
- Managers can enable automatic moderation or review queued text comments for one group or the whole site. The workbench preserves in-page writing briefs and helps merge conflicting settings.
- [Music settings](./admin) support autoplay, resuming a track, restarting it or starting at the first track. The sidebar and floating controls share one playback request.

## 2026-12-21 Writing, management and deployment checks

- The dashboard now has its own welcome animation. Direct links to the workbench and editors skip it. The sign-in form waits for the session check. Switching workspaces supports cancellation, retry and prompts for unsaved changes.
- The [AI workbench](./workbench) supports confirmation, automatic moderation and full access modes. Create categorized and tagged posts and moments, review comments, manage reader accounts and check activity.
- [Writing](./writing) adds reader-side edit links, Markdown folder import, cover focus, selection tools, table editing, paragraph-by-paragraph review, publication comparisons and video cards in moments.
- Manage categories and tags separately for posts and moments. Fill missing labels, merge duplicates and review conflicts. Use the writing calendar and sort by comment count.
- [Account security](./permissions) adds password changes, global sign-out and verified email recovery. Also new are unread replies, [email and Feishu notifications](./webhook), friend request resubmission and localized terms and privacy pages.
- Media names sync across pickers. Private thumbnails and an unused-file filter help manage the library. Customize glass and navigation, resume music or expand lyrics.
- Fixed outbound requests on Workers with older compatibility dates for AI, OAuth, mail, SMS, Feishu, storage and lyrics. Batch notifications now reserve quotas and check for duplicate deliveries together.
- [Cloudflare checks](./capacity) cover Pages, the API and database migrations. The dashboard shows D1 usage. Lists and feeds load in batches. Large audio uploads use streaming.

## 2026-12-20 Media, conversations and staff access

- Preview and [insert audio](./writing) in posts, moments and pages. Embedded playback pauses background music.
- Like original content and comments separately. [View a thread](./comments-storage) or revisit your comments and incoming replies from your profile. The inbox can filter by source, and the dashboard tracks content likes.
- Assign [read-only, editor and manager access](./permissions). Changes require the affected account to sign in again.
- Homepage data loads in parallel. The page starts fetching preset character manifests earlier and skips hidden characters.

## 2026-12-20 Cursor effects and editor controls

- Choose from five [cursor effects](./admin) in the palette, adjust their intensity or follow the site default. The dashboard has its own preference.
- Mobile search focuses the input on opening. Results stay visible while you browse them with the keyboard. Escape returns to the search button.
- The palette remembers the first tap on a slow connection. Tab moves into it and Escape returns to the button. Settings saves send only edited fields and flag conflicting changes to the site effect.
- The character starts above the draft controls and stays where you drag it. Publishing settings support keyboard navigation and preserve the current reading position.

## 2026-12-19 Continuous writing and model selection

- [Posts and moments](./writing) open in dedicated pages. The document grows as you write. Changing views preserves the current section when possible. The syntax menu fits the available screen height.
- Admin sign-in loads separately from writing tools. Page changes, menus and dialogs have short transitions that respect reduced motion.
- [Preview and switch character models](./live2d) with updated sample links. Retry a failed external model without changing the saved selection.

## 2026-12-18 Writing, comment review and overview

- [Post and moment editors](./writing) add visual editing, split previews, a media picker, private recovery and optional AI assistance. Posts support revision history and conflict checks.
- [Comment moderation](./comments-storage) adds a review queue, unanswered messages, bulk actions and temporary mutes. Readers can sort and follow replies.
- The dashboard shows tasks, working copies and recent activity. Search includes categories, tags and public text. See [migration notes](./migration) before upgrading.

## 2026-12-18 Live2D visibility, navigation and liquid glass

- The [Live2D character](./live2d) stays visible when you scroll, open comments or use forms on the site and in the admin panel. You can drag it out of the way or hide it with the star in the lower-left corner. Restoring it keeps it visible until you hide it.
- Drag the default character as soon as its preview appears. If the model fails to load, use the circular arrow to retry without losing your comment draft.
- On small screens the admin panel scales the character down and leaves room to scroll the sign-in form. Speech bubbles leave room for all three control icons.
- Tap the mobile menu once while the script loads and it will open when ready. Tap again, tap elsewhere or press Esc to cancel. The desktop menu now leaves room for search even with longer English and Japanese labels.
- Fixed a build issue that removed the glass blur in some browsers. Choose one of three effects or turn them off in the [admin panel](./admin). White navigation labels over a banner now have a darker backdrop.
- Article and sidebar cards render directly as HTML. Profile links share one interactive component, and browsers can reuse the background texture stylesheet across visits.

## 2026-12-17 Entry animation and replies

- When you open the site or admin panel, Furina and two little companions from the owner's portrait peek out of the waves. All three share one embedded image, saving an extra request. The animation fades when the page is ready. Tap, scroll or press a key to skip it. In-site navigation keeps the top progress bar. The animation respects both system and site preferences for reduced motion.
- If the admin panel is still loading after the animation ends, you can wait, reload in the same language or return to the site. A notice explains when JavaScript is disabled.
- The site and admin panel now open the [Live2D frame](./live2d) directly on Cloudflare Pages, saving one redirect.
- Choose Reply in a thread that requires sign-in. After you sign in through the site's dialog, the editor focuses on your reply. A notice appears if the original comment was removed. Cancelling sign-in clears the selection.
- Posting takes you to the page containing your comment, even when pinned messages fill the first page. [Comments API](./api)

## 2026-12-16 Mobile sign-in, reading and images

- The sign-in and registration tabs stay in view. On short screens and with the keyboard open, scroll the form to reach verification and submit it.
- If you tap several photos while an album is loading, the viewer opens the last one you chose. The next, previous and close buttons are easier to reach on phones.
- When you paste a full URL for a local image into a post or comment, Shirine saves a relative path. It also renews expired signatures for local media in older posts and preserves query parameters on external links. [See how image permissions work](./comments-storage).
- Reduced loading work for the [Live2D companion](./live2d) and page navigation. Fixed disappearing navigation icons. GitHub cards for the site's repository now use the owner's avatar on the About page and in articles.

## 2026-12-15 Editing, uploads and access

- The [admin panel](./admin) warns before discarding unsaved changes. Review references before deleting a media file and retry only failed uploads in a batch.
- [Purchases made with points](./permissions) persist independently of password checks. Re-entering a password for content you already purchased does not cost more points.
- The current page stays readable while the next one loads. When you follow multiple links quickly, the last selection wins. Music can keep playing across pages.
- The admin login form keeps [Turnstile](./turnstile) and the submit button within reach on smaller screens. Verification prompts follow the interface language.

## 2026-12-14 Albums, playback and profile cards

- Fixed a mix-up between numeric slugs and database IDs. Photos and controls update after unlocking an album. Returning to a previous page after signing out triggers an access check.
- The sidebar player and floating playback control share the current track and playback state. Improved image previews and added a Feishu link to the profile card.

## 2026-12-13 Comments, member sections and multiple buckets

- Posts, moments and albums now have collapsed comment sections. Readers can reply, like comments, choose from 30 emoji and include up to three images. Site owners can set a policy per item, pin comments and remove them.
- Select part of a post in the editor to make it visible only to signed-in readers. The rest of the post can stay public.
- Choose R2 or an enabled S3-compatible bucket in the media library or at upload time. Changing the default leaves existing files in place. [Set up comments and storage](./comments-storage).
- The default hue is now 240. The color picker displays the active hue.

## 2026-10-01 to 2026-10-04 Accounts and appearance

- Added [11 OAuth providers](./oauth), [email verification and SMTP](./email) and [optional phone registration](./sms). When enabled, Turnstile applies to both sign-in and registration, including third-party accounts.
- Drag the companion directly and choose one of three glass effects or disable them in system settings. Updated the floating music controls and made uploads from different editors visible in the media library.

## v1.0.0 2026-09-24 Official Release

- The first release used Astro and Svelte with Cloudflare Pages, Workers, D1 and R2 for dynamic posts, albums and media management.
- It included a Markdown reference, an AI writing assistant, daily check-ins, reading permissions, 50 preset avatars, music, a Live2D companion and four interface languages.
- Late September fixes covered post rendering, photos after unlocking an album and loading some playlists.
