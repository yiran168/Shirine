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
bun test
```

The source audit inventories the tree and checks supported script syntax. It also compares the atoms directory with its manifest and reports missing, duplicate or incomplete entries. Run `bun run check:manifest` for that check alone. `bun run check` runs server TypeScript and client Astro checks. `bun run build` packages the Worker, Pages and Rspress documentation. Size checks read the fresh `client/dist` output.

For a focused run, pass a test file.

```bash
bun test test/tier2-boundaries/proxy-media.test.ts
bun test test/tier2-boundaries/public-indexes.test.ts
bun test test/tier2-boundaries/cross-feature-auth-regression.test.ts
bun test test/tier4-scenarios/cloudflare-deployment-workflow.test.ts
```

## Browser checks

- Test the admin, reader and guest views locally. Check sign-out, browser history and member-only paragraphs.
- Publish a post, moment and album with test data. Change upload destinations and check each media library. Verify discussion permissions, replies, likes, pins and deletion.
- At desktop and mobile sizes, check menus, the color slider, music playback, Live2D and album previews.
- Open `/rss.xml`, `/atom.xml` and `/sitemap-index.xml`. Verify their domain, parse the XML and check that restricted text stays out of public exports.

Protocol simulations exercise application behavior. Actual OAuth authorization, email and SMS delivery, provider buckets and online tracks require separate checks with the relevant services.
