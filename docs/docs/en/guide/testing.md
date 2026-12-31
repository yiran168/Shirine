# Testing

Shirine uses Bun's built-in `bun:test` runner with in-memory SQLite and simulated storage. Start with the [development guide](./development) to install dependencies. Local tests run without production accounts.

## Run the checks

Run these commands from the repository root in order.

```bash
bun run check:architecture
bun run check
bun run build
node scripts/check-docs-links.mjs
bun run check:cloudflare
node scripts/check-pages-render.mjs
bun test
```

The architecture check follows local imports, re-exports and literal dynamic imports from Svelte components and Astro browser scripts. It prints the import path if browser code reaches server request handlers, runtime bindings or content collections. Use `import type` for types. Fetch runtime data on the server and pass only the fields the component needs.

The source audit inventories the tree and checks supported script syntax. It also compares the atoms directory with its manifest and reports missing, duplicate or incomplete entries. Run `bun run check:manifest` for that check alone. `bun run check` runs server TypeScript and client Astro checks. `bun run build` packages the Worker, Pages and Rspress documentation. [Capacity checks](./capacity) read the fresh `server/dist` and `client/dist` output.

Run `node scripts/check-api-runtime.mjs` to repeat the API check alone. It uses the pinned Wrangler and `server/wrangler.jsonc` with local handlers for every outbound call. It covers AI categories and tags, pending approval without publication, private S3 uploads, lyrics, OAuth callbacks, verification codes, a batch of 30 reply notifications and rejection of redirects that might forward credentials.

The [Pages Free plan](https://developers.cloudflare.com/pages/platform/limits/) allows up to 20,000 static files and 25 MiB per file. The check compares the combined uncompressed size of Pages Worker modules (`workerUncompressedMiB`) with the [64 MiB limit](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/). Use `workerGzipMiB` to track changes in compressed size.

Run `bun test test/tier2-boundaries/post-index.test.ts` to compare covers, purchases and password gates for guests, members and administrators. The tests also cover pinning, timestamp ties, the 500-post batch boundary and long multibyte titles. The rendering check exercises older API responses and concurrent edits.

The rendering check runs the bundled Worker locally with the pinned Wrangler runtime and `client/wrangler.toml`. It uses a mock API to render the home page, moments, albums, archive, about page, posts and admin panel. It checks the HTML, navigation containers, icons and both mascot settings. Post checks cover comments on and off, locked content and GitHub repository cards. The runtime listens on loopback and needs no production credentials.

Direct visits and refreshes should return the full navigation and sidebars. During internal navigation, Swup sends `X-Requested-With: swup` and reads the head, `main`, `#toc` and `#config-carrier`. The browser keeps the existing music player and mascot. When changing these containers, update `client/astro.config.mjs`, the main layout and the rendering check together. The check also alternates between a member and a guest on a private album, checks four calendar languages and verifies the bytes returned by a media range request.

Local rendering times include the mock API and runtime overhead. To investigate a production resource error, record the time, route and `CF-Ray` response header. Compare them with [Cloudflare’s error reference](https://developers.cloudflare.com/workers/observability/errors/) and CPU and memory data for that deployment. Keep cookies and signed media URLs out of public reports.

The rendering check reads the production CSS to verify the blur rules for all four glass effects and check the initial glass setting on the blog and dashboard. It alternates between two mock configurations and post lists on the same Worker to check that profile links, categories, tags, calendar entries, word counts and glass settings follow the current request.

To test the mobile menu, delay the `SiteNavigationDrawer` script locally. A tap should open the menu once the script loads. A second tap, a tap elsewhere or Esc should cancel it. At a desktop width of 1280 pixels, switch to Japanese and English and check that More and Search each have a separate click target. Open Search with the keyboard and press Esc to return focus to the button.

To check sign-in, registration, avatar selection and the account drawer, locally block a script or stylesheet for `AuthModal`, `AvatarModal` or `UserDrawer`. Restore network access and select **Try again** in the dialog. The page should stay open and show only one error message at a time. Some browsers remember a failed script request. If the retry fails, close the dialog and save any unsent comments or other edits before using **Reload page**. Run `bun test test/tier2-boundaries/lazy-panel.test.ts` to check shared requests and stylesheet recovery.

In a local dashboard, delay each of the site and system settings requests in turn. The title, account switches, check-in rules, banner, profile, and announcement fields should stay disabled until both responses arrive. Fail one request and retry at the top of the page. Entries in independently loaded provider forms should stay intact. After editing the title, interrupt a switch to the AI workspace and cancel it. Check the title again. Leaving an unchanged form should require no confirmation.

For a focused run, pass a test file.

```bash
bun test test/tier2-boundaries/proxy-media.test.ts
bun test test/tier2-boundaries/github-cards.test.ts
bun test test/tier2-boundaries/public-indexes.test.ts
bun test test/tier2-boundaries/cross-feature-auth-regression.test.ts
bun test test/tier2-boundaries/auth-viewport.test.ts
bun test test/tier2-boundaries/registration-policy.test.ts
bun test test/tier2-boundaries/comment-profile.test.ts
bun test test/tier3-combinations/oauth-lifecycle.test.ts
bun test test/tier4-scenarios/cloudflare-deployment-workflow.test.ts
```

The size check also verifies hashed assets referenced by built scripts and styles, including CSS loaded on demand. Inspect any missing dependency reported by the check and rebuild.

## Writing and moderation checks

```bash
bun test test/tier2-boundaries/editor-history.test.ts test/tier2-boundaries/editor-tools.test.ts
bun test test/tier2-boundaries/inbox.test.ts test/tier2-boundaries/writing-assistant.test.ts
bun test test/tier2-boundaries/settings-load.test.ts test/tier2-boundaries/lazy-panel.test.ts
bun test test/tier2-boundaries/music-track-editor.test.ts test/tier2-boundaries/settings-anchor.test.ts test/tier3-combinations/admin-publication.test.ts
bun test test/tier2-boundaries/post-search.test.ts test/tier2-boundaries/admin-content-list.test.ts
bun test test/tier2-boundaries/writing-guide.test.ts test/tier2-boundaries/asset-recovery.test.ts
bun test test/tier2-boundaries/writing-page.test.ts test/tier2-boundaries/navigation-progress.test.ts
bun test test/tier2-boundaries/toolbar-intent.test.ts test/tier2-boundaries/settings-patch.test.ts
bun test test/tier2-boundaries/panel-motion.test.ts test/tier2-boundaries/cursor-effects.test.ts
bun test test/tier2-boundaries/mascot-models.test.ts test/tier2-boundaries/mascot-preload.test.ts
bun test test/tier2-boundaries/audio-embed.test.ts test/tier2-boundaries/storage-channels.test.ts
bun test test/tier2-boundaries/workspace-access.test.ts test/tier2-boundaries/protected-history.test.ts
bun test test/tier2-boundaries/discussion-activity.test.ts
```

Use local fixtures to check three workflows across pages.

- Give a collaborator read access. Check that they can view drafts but cannot publish, upload, like or change settings. Switch them to edit access. A save from their old session should require signing in again. After signing in, confirm that they can publish but still cannot change staff access.
- Insert a library clip and a built-in track in a post, a moment and a standalone page. Switch editor modes and check the order and titles. After publication, test seeking, pausing background music when a clip plays, and access to protected audio after signing out.
- On a slow connection, like a post and immediately open its comments. Let the earlier comment list arrive after the like succeeds. The heart and count should retain the new state. Like a comment and verify that the post count stays unchanged. Use replies spanning two pages to check **View thread**, returning to the original comment and following the source link from the profile.

Check a long post at desktop and phone widths. Scroll the document, jump to a repeated heading and switch between source, split, preview and visual modes. Check title wrapping, slash commands at the end of the document, publishing after a reload and Back. At landscape height, scroll to and activate the last entry in both syntax menus.

At desktop and phone widths, create a post, recover a working copy, compare revisions and publish two consecutive moments. Check old custom containers, images, code and equations. Edit the same article in two windows and verify a stale save reports a conflict. In a signed-out window, check member text, comments before and after review, and search totals. AI tests use a simulated provider without a real key.

Start a new moment, press Back and cancel leaving. Check that the text is intact. Save a working copy and open it from Continue writing in the overview. Delay the initial draft read, a save and an image upload separately. Return to Moments and verify the final edits, thumbnail and caption. Repeat with autosave disabled and confirm no automatic write. Pressing `Ctrl/⌘ + Enter` in the body should submit once. Pressing it inside a caption, location or AI input must never publish.

Delay the first Moments list request, open the overview, return to Moments and release the first request last. The second result should remain visible. Make the second page of Posts fail. Verify that the last complete list remains visible with edit and delete disabled. Retry the list and check that new writing is intact. Add the same image twice with different captions, reorder, save a working copy and publish. Find the moment by its text and check both captions in the editor and the alt text on the public page.

## Browser checks

### Slow networks and navigation

1. Serve a production build locally and delay the main stylesheet on the home and admin pages. Allow the same path with `?retry=1`. Each fresh visit should start one fallback preload after five seconds. If it wins, the page should render without a reload or loss of input. Visit Moments and Albums, then go back. Only one main stylesheet should remain.
2. Let the original finish first, then simulate a failed fallback on a new visit. Both pages should keep the original stylesheet. Repeat with data saver or a simulated 3G connection and verify that no fallback request starts.
3. Enable [read counting](./admin) in a test database. From the homepage, visit a public post, moment and album, keeping each visible for at least four seconds. Check for one read each. Locked views, short stays and visits while counting is off should add none. Turning off counting clears the totals, so keep this test off production.
4. Switch registration on and off from a second window. Follow a link to members-only content in the first window and check the unlock card and account menu. Sign-in should remain available when registration is off.

### Administration and editing

- Open the model settings from the AI workbench. Delay both the account module and its requests. Check that the linked panel stays in view until you scroll or change tabs. Model inputs should remain disabled while settings load.
- Use a silent WAV and delay the upload. Check that a failed upload keeps the old URL and duration. Switch URLs twice and respond in reverse order. A late response must not change a newer duration or a manual edit. At 320 pixels, switch the admin language and verify that the active tab and the selected playback option fit.
- Try **Suggest tags** on a post and a moment with existing tags. Clear the result, retype it, apply and undo. Check the body and original tags. Interrupt a streaming response and verify that the incomplete text cannot be applied directly.

- With reduced motion both on and off, open search on desktop and mobile. Type immediately, press Tab or the down arrow, wait on a result and press Enter to open it. Escape should return focus to the search button. Moving focus outside should close the panel.
- Set the browser default font size to 14, 16 and 20 pixels. Check both sides of the corresponding 896, 1024 and 1280 pixel breakpoints. When results appear, only one search field should be visible. Resizing across a breakpoint should close the previous panel.
- In portrait and landscape, search for a post with a long, unbroken title. Check that it wraps without hiding the arrow or requiring horizontal scrolling.
- Delay the palette script, tap once and release the response. The panel should open. Repeat with a double tap, Escape, an outside tap and navigation. These should cancel the pending request. Tab into and out of the panel, then check that Escape restores focus.
- Open two dashboard tabs. Change the site effect in one and the title in the other. Both should persist. Change the effect in both tabs and test each conflict choice. Simulate a failed system save and verify that retrying skips the site fields already saved.
- At a width of 320 pixels, check all five icons and their labels in each UI language. Open both the language and user menus with the keyboard. Close and reopen each menu quickly and check for invalid keyframe warnings.
- In Chromium and WebKit, block a script or stylesheet for series, comments or account settings. Restore the network and retry the affected panel. Check the site title you typed and the panel styles. The page should stay open without submitting. Fail twice and verify that retry and manual reload are both available.
- Open a post with the document arriving before its editor script, then reverse the order. When the script fails, retry should reuse a finished read and start a new read if it was interrupted. Block the visual editor once, type Markdown and switch back to visual mode. Check that the text remains.
- In a local test, fail the settings request and check that saving is disabled. Delay the retry, visit Overview, return to Settings and choose an effect. Release the older response. The choice should remain unchanged and no write should occur before saving.
- Set different site and dashboard effects. Use two reader tabs to check all five styles, intensity, opt-out, reload, the site default and navigation. Changing the site default must preserve an explicit opt-out. Test touch, text input, dragging and both motion preferences.
- At phone width, restore a working copy from the overview. Check that the initial character position clears the undo action. Drag the character and confirm your placement persists across writing pages. Tab through the publishing panel and check that focus stays out of the covered document.

- Open the home page and admin panel in both themes, including phone landscape and portrait. Confirm the animation fades when content is ready. Test skipping it with a tap, key or scroll. In-site navigation should show only the top progress bar. Check both the system and site settings for reduced motion.
- Delay the admin script locally and skip the animation or wait two seconds. Verify that you can reload in the same language or return to the site. Resume the script and confirm the sign-in screen replaces the loading message. With JavaScript disabled, the return link should still work.
- Pin 20 comments on a test site. Reply on the next page and sign in through the dialog. Check the reply target, submit and confirm the new reply is visible. Cancelling sign-in and signing in separately should open a regular comment form.

- Keep a signup form open, then turn off [Allow registration](./admin#allow-registration) in another admin window. Submitting the old form should show the notice. Sign in with an existing account and open a discussion. Re-enable signup and check the links on locked posts and albums.
- Start a comment, then enable comment verification in another window. Submitting the draft should keep the text and show a challenge. After editing your nickname, check your replies and the names in quotes.
- Open registration at 320 CSS pixels wide. Focus the email, nickname and verification code fields with the keyboard open. Rotate the screen and scroll to the last field. The focused field and Close should remain reachable. Switching to sign-in should return to the top, and closing the dialog should restore focus to its opener.
- Use [Turnstile test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) locally to simulate success and failure. Check that sending codes, signing in, registering and starting OAuth stay disabled until verification succeeds. After requesting a code, complete the new challenge and submit the six digits. Retry a failed challenge, switch languages on the admin sign-in page and expand a comment form. Keep test keys off the live site.
- Test the admin, reader and guest views locally. Check sign-out, browser history and member-only paragraphs.
- Publish a post, moment and album with test data. Change upload destinations and check each media library. Verify discussion permissions, replies, likes, pins and deletion.
- At desktop and mobile sizes, check menus, the color slider, music playback, Live2D and album previews.
- Drag the character over an article, scroll and open comments on a phone. Verify that the character and lower-left button stay visible and all three icons work. Hide and restore it, wait at least 10 seconds, then drag it again. Check that the admin login button works and that the two pages remember separate visibility choices.
- Delay the renderer script locally. Make sure the form stays clickable before the preview appears. Drag the preview off the image URL field and let the model load during the gesture. Check that the drag continues. Simulate a script failure, type a comment and retry with the circular arrow. Verify the draft and the character position are preserved.
- Follow the profile picture to About and check the categories after going back. Preview post and moment images and open an album in the middle. Navigate between images, close the viewer and follow another link. Check for asset load errors.
- On a slow connection, choose two thumbnails before an album or moment finishes loading. Only the last selection should open. Press Esc, click elsewhere or navigate away while waiting and check that the previous selection stays closed. At 320 pixels wide, swipe through the toolbar and check that whole icons fit and Close remains accessible. Switch languages and verify the tooltips and accessible names.
- On a slow connection, start a local track and visit moments, albums and the archive. Go back and forward. The current text should stay readable until the next page arrives. Verify that playback continues, the mascot stays visible and the active link matches the URL. After several rapid clicks, the progress bar should disappear when the last visit finishes.
- Open `/rss.xml`, `/atom.xml` and `/sitemap-index.xml`. Verify their domain, parse the XML and check that restricted text stays out of public exports.

Protocol simulations exercise application behavior. Actual OAuth authorization, email and SMS delivery, provider buckets and online tracks require separate checks with the relevant services.
