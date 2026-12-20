# Shirine guide

Shirine uses Astro 7 and Svelte 5 on Cloudflare Pages. A Worker handles sign-in, comments and media access. D1 stores the content. Files can live in private R2 or S3-compatible buckets.

## Start here

| Goal | Guide |
| --- | --- |
| Launch a site | [Deploy](./deploy) · [Environment variables](../env) |
| Check a build or monitor usage | [Cloudflare capacity and usage](./capacity) |
| Update an existing site | [Changelog](./changelog) · [Migration](./migration) |
| Try it on your computer | [Development](./development) · [Testing](./testing) |
| Write, restore revisions and configure AI | [Writing posts and moments](./writing) |
| Authorize AI writing, moderation and account actions | [AI workbench and execution modes](./workbench) |
| Receive reply, moderation and friend request reminders | [In-site notifications, email and Feishu](./webhook) |
| Publish and manage content | [Admin panel](./admin) · [Accounts and points](./permissions) |
| Set permissions and choose an upload destination | [Comments, member sections and storage](./comments-storage) |
| Configure accounts | [OAuth](./oauth) · [Email and SMTP](./email) · [Optional phone registration](./sms) · [Turnstile](./turnstile) |
| Offer subscriptions | [RSS, Atom and sitemaps](./rss) |

## Publish and manage content

Publish from `/admin/` and refresh the blog to see the result. Each post, moment and album can allow comments from guests, limit them to signed-in readers or close the discussion. Readers load comments when they expand the section. Use `::: login` to mark members-only paragraphs in a public article.

Set the default bucket in the admin panel. You can change the destination at individual upload controls, including editors, albums, the profile card and system settings. Existing files remain in their original bucket.

## Customize the reading experience

- The default hue is **240**. The color panel shows the current number and slider position. You can turn glass effects off or choose one of three styles.
- Set [Live2D](./live2d) visibility independently on the blog and in the admin panel. Drag the character directly to move it.
- Set autoplay in the global music player settings. The sidebar and floating controls share one track and playback position. Local audio, private media and online playlists are supported. Click play if the browser blocks autoplay. Third-party tracks depend on availability and licensing.

[Browse the source](https://github.com/yiran168/Shirine)
