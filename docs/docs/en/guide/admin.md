# Admin panel

Open `/admin/` on the blog domain. A fresh site uses the [setup method chosen during deployment](./deploy). An existing site asks for an administrator account. Public registration creates a reader.

## Publish content

- **Posts.** Save a draft or publish Markdown, a slug, cover, categories, tags and access rules. Select a paragraph and use the login-only editor action for a [member section](./comments-storage).
- **Reading access.** Choose public, sign-in, points, or password-only access. Posts and albums can also require a password alongside sign-in or points. A cost of zero lets signed-in readers unlock for free. Leave an existing password blank to keep it.
- **Moments and albums.** Add text, photos and access settings. For albums, check the saved photo count and preview. Use the storage selector at the upload control to choose a destination.
- **Album visibility.** Enter comma-separated tags for readers to filter by. Only administrators can see a draft. Publish the album and use **Copy link** to share it. Hiding a published album removes it from the public list and sitemap. Anyone with the link can still open it under the selected access rules. Require a login, password or points to restrict access.
- **Additional password.** A login or points album can also require a password. Readers sign in first, then enter the password. Each account pays once per album. If the password changes or its verification expires, returning readers only need to verify the password again.
- Leave the password blank when editing to keep the current password. Uncheck the additional password option and save to remove both the password and its hint. Choose password-only access to allow visitors to enter without an account.
- **Pages.** Use the page editor for independent content. Skills, projects and devices have dedicated managers. Drag the handle on a group or entry to change the order where supported.

When you publish, the Worker writes the update to D1. Refresh the public page to see the result. Uploaded media stays in the bucket selected at upload time.

The post, album, moment and page editors ask before discarding changes. Wait for uploads and saves to finish before closing an editor. New moment text stays in memory when you switch dashboard tabs. Refreshing or signing out clears it. Add each image link before publishing. Save long posts as drafts as you work.

## Manage readers and discussions

Set a discussion policy for each post, moment or album. Use comment management to pin or delete a message. Review friend-link applications in the friend manager. See [roles and points](./permissions) before editing accounts.

## System settings

- Edit the blog title, color, profile links and the GitHub destination in the More menu. The color panel starts at hue 240. Choose one of three liquid glass styles or turn the effect off.
- Configure [Live2D](./live2d) independently for readers and administrators. The music settings control autoplay for the sidebar and floating player.
- Configure [Turnstile](./turnstile), [OAuth](./oauth), [email verification](./email) and [optional phone signup](./sms). Use the save control in the corresponding settings section.
- Add [private storage destinations](./comments-storage), test access and choose a default. Changing the default leaves existing files in place.

## Profile links

In **System settings**, open the site owner's profile and find **Social Links**. New sites show Twitter, Steam, GitHub, Bilibili, QQ and Feishu. The last three links initially point to the services' homepages.

1. Paste a public profile or sharing URL into the corresponding row. For QQ, use a full URL. Keep private invitations off the public card.
2. Clear a URL to hide its link or delete the row to remove it. Use the platform presets to add it back. The Feishu preset uses the bundled `feishu` icon.
3. Save the appearance and system settings, then refresh the blog. The GitHub destination in the More menu and the OAuth settings have separate controls.
