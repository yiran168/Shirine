# Testing

Shirine uses Bun's built-in `bun:test` runner with in-memory SQLite and simulated storage. Start with the [development guide](./development) to install dependencies. Local tests run without production accounts.

## Run the checks

Run these commands from the repository root in order.

```bash
bun scripts/audit-source.mjs
bun run check
bun run build
node scripts/check-docs-links.mjs
bun scripts/check-cloudflare-limits.mjs
node scripts/check-pages-render.mjs
bun test
```

The source audit inventories the tree and checks supported script syntax. It also compares the atoms directory with its manifest and reports missing, duplicate or incomplete entries. Run `bun run check:manifest` for that check alone. `bun run check` runs server TypeScript and client Astro checks. `bun run build` packages the Worker, Pages and Rspress documentation. Size checks read the fresh `client/dist` output.

The rendering check runs the bundled Worker locally with the pinned Wrangler runtime and `client/wrangler.toml`. It uses a mock API to render the home page, moments, albums, archive, about page, posts and admin panel. It checks the HTML, navigation containers, icons and both mascot settings. Post checks cover comments on and off, locked content and GitHub repository cards. The runtime listens on loopback and needs no production credentials.

Direct visits and refreshes should return the full navigation and sidebars. During internal navigation, Swup sends `X-Requested-With: swup` and reads the head, `main`, `#toc` and `#config-carrier`. The browser keeps the existing music player and mascot. When changing these containers, update `client/astro.config.mjs`, the main layout and the rendering check together. The check also alternates between a member and a guest on a private album, checks four calendar languages and verifies the bytes returned by a media range request.

Local rendering times include the mock API and runtime overhead. To investigate a production resource error, record the time, route and `CF-Ray` response header. Compare them with [Cloudflare’s error reference](https://developers.cloudflare.com/workers/observability/errors/) and CPU and memory data for that deployment. Keep cookies and signed media URLs out of public reports.

The rendering check reads the production CSS to verify the blur rules for all three glass effects. It alternates between two mock configurations and post lists on the same Worker to check that profile links, categories, tags, calendar entries, word counts and glass settings follow the current request.

To test the mobile menu, delay the `SiteNavigationDrawer` script locally. A tap should open the menu once the script loads. A second tap, a tap elsewhere or Esc should cancel it. At a desktop width of 1280 pixels, switch to Japanese and English and check that More and Search each have a separate click target. Open Search with the keyboard and press Esc to return focus to the button.

For a focused run, pass a test file.

```bash
bun test test/tier2-boundaries/proxy-media.test.ts
bun test test/tier2-boundaries/github-cards.test.ts
bun test test/tier2-boundaries/public-indexes.test.ts
bun test test/tier2-boundaries/cross-feature-auth-regression.test.ts
bun test test/tier2-boundaries/auth-viewport.test.ts
bun test test/tier4-scenarios/cloudflare-deployment-workflow.test.ts
```

The size check also verifies hashed assets referenced by built scripts and styles, including CSS loaded on demand. Inspect any missing dependency reported by the check and rebuild.

## Writing and moderation checks

```bash
bun test test/tier2-boundaries/editor-history.test.ts test/tier2-boundaries/editor-tools.test.ts
bun test test/tier2-boundaries/inbox.test.ts test/tier2-boundaries/writing-assistant.test.ts
bun test test/tier2-boundaries/post-search.test.ts
```

At desktop and phone widths, create a post, recover a working copy, compare revisions and publish two consecutive moments. Check old custom containers, images, code and equations. Edit the same article in two windows and verify a stale save reports a conflict. In a signed-out window, check member text, comments before and after review, and search totals. AI tests use a simulated provider without a real key.

Start a new moment and immediately open the overview. Verify that the latest text appears in Continue writing. Delay the initial draft read, a save and an image upload separately. Return to Moments and verify the final edits, thumbnail and caption. Repeat with autosave disabled and confirm no automatic write. Pressing `Ctrl/⌘ + Enter` in the body should submit once. Pressing it inside a caption, location or AI input must never publish.

## Browser checks

- Open the home page and admin panel in both themes, including phone landscape and portrait. Confirm the animation fades when content is ready. Test skipping it with a tap, key or scroll. In-site navigation should show only the top progress bar. Check both the system and site settings for reduced motion.
- Delay the admin script locally and skip the animation or wait two seconds. Verify that you can reload in the same language or return to the site. Resume the script and confirm the sign-in screen replaces the loading message. With JavaScript disabled, the return link should still work.
- Pin 20 comments on a test site. Reply on the next page and sign in through the dialog. Check the reply target, submit and confirm the new reply is visible. Cancelling sign-in and signing in separately should open a regular comment form.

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
