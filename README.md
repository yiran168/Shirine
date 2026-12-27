<p align="center">
  <img src="client/public/logo/icon.webp" alt="Shirine Logo" width="120" height="120" style="border-radius: 28px;" />
</p>

<h1 align="center">Shirine</h1>

<p align="center">
  <strong>Material 3 Expressive Dynamic Full-Stack Anime Blog System</strong>
</p>

<p align="center">
  <a href="https://github.com/yiran168/Shirine/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License" /></a>
  <a href="https://github.com/yiran168/Shirine/actions"><img src="https://img.shields.io/badge/CI%2FCD-Cloudflare%20Pages%20%2B%20Workers-orange.svg" alt="Deploy" /></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-7-BC52EE.svg" alt="Astro" /></a>
  <a href="https://svelte.dev"><img src="https://img.shields.io/badge/Svelte-5-FF3E00.svg" alt="Svelte" /></a>
  <a href="https://developers.cloudflare.com/workers/"><img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20R2-F38020.svg" alt="Cloudflare" /></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="https://yiran168.github.io/Shirine/en/guide/">Documentation</a> · <a href="https://yiran168.github.io/Shirine/en/guide/changelog.html">Changelog</a>
</p>

Shirine is a personal blog built with Astro 7 and Svelte 5 on Cloudflare Pages, Workers, D1 and private object storage. Write in the browser, publish from `/admin/` and refresh the site to read the new post.

## What you can do

- **Write and publish** posts, moments, albums and custom pages. Use visual and Markdown editing, live previews, private autosave, post history and optional AI assistance. Insert images or playable audio from the media library. Protect selected paragraphs, posts or albums.
- **[Publishing and reading history](https://yiran168.github.io/Shirine/en/guide/publishing.html)** covers scheduled drafts, series, publication checks, AI maintenance, trash, backups, alerts and change history. Readers can save items, follow updates, resume posts and check points and unlocks.
- **Review AI proposals** in the [admin workbench](https://yiran168.github.io/Shirine/en/guide/workbench.html). It starts paused. Choose manual confirmation, automated comment review or authorized actions for publishing and account management. Review categories and tags for both posts and moments.
- **Moderate discussions** on each post, moment and album. Readers can like the original and individual replies, link to comments and revisit their conversations. Review and filter messages by source, batch-process, reply or pin from the dashboard.
- **Choose storage at upload time** in the editors, profile settings and media library. Use the bound R2 bucket or add private S3-compatible destinations. The Worker serves protected files through short-lived same-origin URLs.
- **Configure accounts** with email, optional phone signup, Turnstile and 11 OAuth providers. Assign read-only, editor or manager access in the dashboard. The avatar menu adapts to guests, readers and staff.
- **Personalize the blog** with 50 anime avatars, a hue slider, four glass effects, Live2D and synchronized sidebar and floating music controls. Switch between Simplified Chinese, Traditional Chinese, English and Japanese.

## Run locally

Use Node.js 24 and Bun. In the repository root run the following commands.

```bash
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev:server
```

In a second terminal run `bun run dev:client`. Open [Shirine](http://127.0.0.1:4321/) and the [admin setup wizard](http://127.0.0.1:4321/admin/). Local data stays separate from Cloudflare. See [development](https://yiran168.github.io/Shirine/en/guide/development.html) and [testing](https://yiran168.github.io/Shirine/en/guide/testing.html).

## Deploy to Cloudflare

Follow the [deployment guide](https://yiran168.github.io/Shirine/en/guide/deploy.html) to configure GitHub Actions. New sites can set `SETUP_TOKEN` for the first administrator at `/admin/` or use `ADMIN_PASSWORD` and an optional `ADMIN_USERNAME`. Public signups create readers.

**Use a dedicated R2 bucket.** The deployment workflow disables its public domains. For an existing site, [back up D1 and check resource names](https://yiran168.github.io/Shirine/en/guide/migration.html). Preserve `JWT_SECRET` to keep encrypted credentials readable.

[Cloudflare limits](https://yiran168.github.io/Shirine/en/guide/capacity.html) · [Editors and AI writing](https://yiran168.github.io/Shirine/en/guide/writing.html) · [Comments and storage](https://yiran168.github.io/Shirine/en/guide/comments-storage.html) · [OAuth](https://yiran168.github.io/Shirine/en/guide/oauth.html) · [Email and SMTP](https://yiran168.github.io/Shirine/en/guide/email.html) · [Phone signup](https://yiran168.github.io/Shirine/en/guide/sms.html)

## License

Code is available under the [MIT License](LICENSE). The illustrations and character artwork retain their original rights. See the [avatar sources and usage notes](docs/maintenance/avatar-sources.md).
