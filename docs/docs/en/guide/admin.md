# Admin panel

Open `/admin/` on the blog domain. A fresh site uses the [setup method chosen during deployment](./deploy). An existing site asks for an administrator account. Public registration creates a reader.

## Publish content

- **Posts.** Save a draft or publish Markdown, a slug, cover, categories, tags and access rules. Select a paragraph and use the login-only editor action for a [member section](./comments-storage).
- **Moments and albums.** Add text, photos and access settings. For albums, check the saved photo count and preview. Use the storage selector at the upload control to choose a destination.
- **Pages.** Use the page editor for independent content. Skills, projects and devices have dedicated managers. Drag the handle on a group or entry to change the order where supported.

When you publish, the Worker writes the update to D1. Refresh the public page to see the result. Uploaded media stays in the bucket selected at upload time.

## Manage readers and discussions

Set a discussion policy for each post, moment or album. Use comment management to pin or delete a message. Review friend-link applications in the friend manager. See [roles and points](./permissions) before editing accounts.

## System settings

- Edit the blog title, color, profile links and the GitHub destination in the More menu. The color panel starts at hue 240. Choose one of three liquid glass styles or turn the effect off.
- Configure [Live2D](./live2d) independently for readers and administrators. The music settings control autoplay for the sidebar and floating player.
- Configure [Turnstile](./turnstile), [OAuth](./oauth), [email verification](./email) and [optional phone signup](./sms). Use the save control in the corresponding settings section.
- Add [private storage destinations](./comments-storage), test access and choose a default. Changing the default leaves existing files in place.
