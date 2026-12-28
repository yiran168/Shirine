# Admin panel

Open `/admin/` on the blog domain. A fresh site uses the [setup method chosen during deployment](./deploy). An existing site asks for an administrator account. Public registration creates a reader.

Review [workspace access](./permissions) before appointing collaborators. Each person sees the actions allowed for their account.

## Common tasks

- Open [Publishing](./publishing) to schedule drafts, arrange series, check posts, restore deleted content, export backups and configure alerts.

- In the overview, check [database usage](./capacity) and open the 12-week writing calendar. Select a day to see entries. Sort posts and moments by comment count.
- Manage [categories, tags, cover focus and video cards](./writing) in the relevant content section. Preview bulk changes before applying them.
- Open the [AI workbench](./workbench) for confirmation, automatic moderation and full access modes. Staff roles and workbench execution settings are separate.

## Publish content

- **Posts.** Save a draft or publish Markdown, a slug, cover, categories, tags and access rules. Select a paragraph and use the login-only editor action for a [member section](./comments-storage).
- **Reading access.** Choose public, sign-in, points, or password-only access. Posts and albums can also require a password alongside sign-in or points. A cost of zero lets signed-in readers unlock for free. Leave an existing password blank to keep it.
- **Moments and albums.** Add text, photos and access settings. For albums, check the saved photo count and preview. Use the storage selector at the upload control to choose a destination.
- **Album visibility.** Enter comma-separated tags for readers to filter by. Only administrators can see a draft. Publish the album and use **Copy link** to share it. Hiding a published album removes it from the public list and sitemap. Anyone with the link can still open it under the selected access rules. Require a login, password or points to restrict access.
- **Additional password.** A login or points album can also require a password. Readers sign in first, then enter the password. Each account pays once per album. If the password changes or its verification expires, returning readers only need to verify the password again.
- Leave the password blank when editing to keep the current password. Uncheck the additional password option and save to remove both the password and its hint. Choose password-only access to allow visitors to enter without an account.
- **Pages.** Use the page editor for independent content. Skills, projects and devices have dedicated managers. Drag the handle on a group or entry to change the order where supported.

When you publish, the Worker writes the update to D1. Refresh the public page to see the result. Uploaded media stays in the bucket selected at upload time.

Posts and moments save private working copies automatically. Wait for confirmation before leaving. The same administrator can resume a copy from the overview within 30 days. Wait for uploads and saves to finish before closing an editor. See [writing, revision history and AI setup](./writing).

Posts and moments have dedicated writing pages. Use the back arrow to return to the list. Confirm the saved status before leaving. The editor asks before discarding edits. Albums and standalone pages still use dialogs and require manual saves.

## Overview

Choose 7 or 30 days to inspect recent activity. **Content likes** counts active likes on posts, moments and albums by the day they were given (UTC+8). It excludes withdrawn likes and likes on comments. Open a task to see comments awaiting review, unanswered comments, friend requests or post drafts. **Continue writing** opens a recent working copy. When [shared revisions](./writing) need attention, **Awaiting my review** opens pending submissions assigned to you or left unassigned. **Returned to me** lists your submissions with feedback. In post management, choose **My submissions** and select a status to open the revision.

After an upgrade, opening the overview also indexes older public posts in batches. It resumes on your next visit if interrupted.

## Manage readers and discussions

Set a discussion policy for each post, moment or album. Comments publish immediately by default. To review them first, choose guest comments or all comments from non-administrators. The inbox groups comments by source. The badge counts your unread messages. Mark a group or the entire inbox as read separately from moderation. Managers can enable automatic review of new comments or request AI suggestions for the current queue. AI suggestions go to the reply box for review. See [moderation](./comments-storage) for details.

Review friend-link applications in the friend manager. Return a signed-in user's application with a private reason so they can edit and resubmit it. A guest's submission has no associated account. Enable [reminders](./webhook) for pending comments and applications. See [roles and points](./permissions) before editing accounts.

## Music on return visits

In **System settings → Music Player**, choose automatic or manual playback and a return position. Save the settings. Both controls use one player.

- **Resume where I left off** is the default. The position stays in this browser. If the saved song is missing, the player uses an available track.
- **Restart the last song** starts that track at zero.
- **Start at the first song** clears the saved position.

For custom tracks, choose a storage destination for audio or artwork. After an audio upload succeeds, the editor reads the duration from the selected file. A failed upload keeps the existing URL and duration. You can enter the number of seconds manually while waiting. Your edit takes priority. Wait for the upload to finish and check the duration before saving.

With autoplay off, pressing play starts from the chosen position. With autoplay on, the browser can still block sound until you interact. Press play to retry. Navigating between pages keeps a manual pause.

In resume mode, moving the slider while paused also saves the new position. When you return, the player reads the track information and loads the audio at that position. You can pause while it buffers. The bars start moving when playback begins.

If a transfer fails, use the retry button in the sidebar or floating player to resume the current song.

A mixed playlist starts with local audio and adds online tracks after half a second of playback. Open the playlist to browse all tracks right away. Resuming a saved online track also loads the list immediately. Local tracks in a mixed playlist remain playable while the online feed is down.

The built-in MP3 and WAV tracks support seeking. If your custom domain uses extra cache or proxy rules, preserve byte requests for audio. External tracks depend on the provider’s support for seeking.

## System settings

- Edit the blog title, color, profile links and the GitHub destination in the More menu. The color panel starts at hue 240.
- Configure [Live2D](./live2d) independently for readers and administrators. The music settings control autoplay for the sidebar and floating player.
- Configure [Turnstile](./turnstile), [OAuth](./oauth), [email verification](./email) and [optional phone signup](./sms). Use the save control in the corresponding settings section.
- Add [private storage destinations](./comments-storage), test access and choose a default. Changing the default leaves existing files in place.
- The optional [writing assistant](./writing) requires a provider key. Set the endpoint, key and model, then save the settings. Review the material before sending a request and decide which suggestions to use.

### Save and restore appearance presets

In **Settings → Appearance presets**, set the hue, header alignment, cards, sidebars, glass and public cursor effect. Enter a name and choose **Save preset**. Each manager can keep ten private presets and access them on other devices with the same account.

**Load** fills in the form. **Publish appearance only** applies just the appearance changes and leaves other unsaved changes in the form. Readers keep their personal palette preferences, and each administrator keeps their own cursor settings.

After publishing a change, choose **Load previous**, check the values and publish again to restore them. The site keeps one shared restore point. Editing the title, music or storage settings leaves it intact. If another manager publishes first, load their latest settings or keep your own edited fields and merge the rest. Review the result before publishing. Deleting a preset leaves the live site untouched.

### Cards and sidebars

Expand **Cards and sidebars** to set spacing (8–24 px), corner radius (0–32 px) and background opacity (50–100%). Text panels keep at least 92% opacity. Cards have solid backgrounds when visitors request higher contrast or reduced transparency.

Drag a handle within its column, use the arrow buttons or focus a handle and press the up or down key. Slots below the dashed line stick on scroll. Disabled widgets are skipped. Announcements appear only on the home page, and the table of contents appears only on posts. Narrow screens retain their single-column layout.

Choose **Reset** next to a slider to inherit that setting from the theme. **Reset layout** restores all three card controls and both sidebar orders. Publish the changes when ready.

### Navigation, glass and reading

Reorder navigation items with the drag handle or arrows. Changing an item's group moves it to the end of the new group. Publish terms and a privacy policy as pages, then associate a default and optional translations with registration, third-party authentication and the footer.

Under **Liquid glass**, select **Mist**, **Prism**, **Crystal**, **Liquid** or **Off**. Preview the change in the current tab, then save to apply it to both the blog and the dashboard. Discarding the change restores the saved style.

**Liquid** adds rounded highlights to navigation and floating controls. Compatible desktop browsers refract the backdrop at the edges of the top bar. Touch devices use a lighter blur and press feedback. Reduced motion turns off pointer tracking. High contrast and reduced transparency preferences take priority.

Choose how music starts on return visits. Add plain or timestamped lyrics to a track for readers to open on demand.

### Allow registration

Open **Admin → System settings → Registration and verification**, change **Allow registration** and select **Save registration and verification**. This saves only these switches and the Turnstile keys. Saving all system settings also includes this section. Registration starts enabled on new sites and existing sites without this setting.

Turning it off hides sign-up links and stops email and phone registration, delivery of signup codes and first-time third-party registration. Signed-in readers keep their sessions. Existing users can still sign in with a password or linked provider. Provider buttons stay visible because the site identifies a linked account only after the provider returns.

Turning it back on preserves the existing email, phone, provider and Turnstile settings. To check the result, open the blog in a signed-out window and select the avatar in the navigation bar.

### Cursor effects

Open **System settings → Cursor effects**. Set the **Site default** and save the site settings. New visitors and readers who use the site default get this choice. **My dashboard** changes immediately and only applies to the dashboard in this browser.

Saving submits only the fields you changed. If another tab changes the site default before you edit it, the control updates automatically. If both tabs changed it, choose **Use latest effect** or **Keep my choice**, then save. The dashboard keeps the other edits in your form.

Readers can open the palette in the top-right corner and select White glow, Theme glow, Stars, Ripples or Fireflies. The intensity ranges from 1% to 100%. Turning the switch off saves that choice. **Use site default** removes the personal override.

With the palette button focused, press Enter or Space to open it, then Tab to move into the panel. Escape closes the panel and returns focus to the button. If the page is still loading, tap once to open when ready or twice to cancel.

Effects start off with White glow preselected at 40%. They appear during mouse movement and stay out of the way during typing, dragging, touch input and reduced motion. Clearing browser site data resets personal choices.

## Profile links

In **System settings**, open the site owner's profile and find **Social Links**. New sites show Twitter, Steam, GitHub, Bilibili, QQ and Feishu. The last three links initially point to the services' homepages.

1. Paste a public profile or sharing URL into the corresponding row. For QQ, use a full URL. Keep private invitations off the public card.
2. Clear a URL to hide its link or delete the row to remove it. Use the platform presets to add it back. The Feishu preset uses the bundled `feishu` icon.
3. Save the appearance and system settings, then refresh the blog. The GitHub destination in the More menu and the OAuth settings have separate controls.

## Interaction by publication

Select 7 or 30 days in the overview and open **Content performance**. Sort the top ten active published posts, moments and albums by comments, content likes, unanswered messages or reads. A title opens the associated discussion. The unanswered count opens the reply queue. The count includes only new comments during that period, while the queue also shows older outstanding items.

Read counting is off by default. A manager can enable it below the table. An accessible detail view must remain visible for four seconds. Listing previews, locked content and staff views are excluded. The client respects Do Not Track and Global Privacy Control. Repeat views can count more than once.

The optional table contains only the target, day and total. Reports cover up to 30 days in UTC+8. New counts clear older rows. Disabling the feature clears the totals and preserves discussions and likes. Update your privacy notice as appropriate.

## Search, data saver and music room

- Exact titles rank above partial title matches, categories and tags, summaries and public text. Open all results to combine category and tag filters, then sort by relevance, newest or oldest. Pagination keeps those selections in the URL and shows up to 15 posts per page. Guest searches exclude restricted text and members-only passages.
- Menu counts cover all matches for the keyword. Each menu includes up to 100 popular choices. The result total reflects the selected combination. Clear filters to keep just the keyword.
- Choose automatic, reduced or regular loading in the palette. The reduced setting pauses banner rotation and skips speculative image loading. It leaves the mascot and manual playback available. Motion has its own setting.
- Open `/music/` from the sidebar track name or the information in the expanded floating player. Search by track or artist, locate the current track and return without restarting playback during a site visit.
- Tracks with lyrics attached by the site owner support full-screen reading. Select a timed line to seek. Choose **Follow playback** to resume automatic scrolling. Only share material you have permission to use.
