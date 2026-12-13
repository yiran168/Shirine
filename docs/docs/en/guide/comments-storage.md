# Comments, member-only fragments and storage

Native comments on database posts, moments and albums are collapsed by default. Expanding loads paginated comments with replies, likes, emoji and up to three HTTPS image URLs. Text is escaped; submitted HTML is never executed.

Choose public commenting, signed-in commenting or comments off when creating a post, moment or album. The initial policy and the content are saved together. To change a published item's policy, use the editor or the Comments admin tab and save the comment setting. The Comments tab also supports pinning and deletion. Deletion removes text, images and identity while retaining a placeholder for replies. All reads and writes enforce the parent content's draft, login, points and password restrictions. Turnstile applies to submissions when enabled. Anonymous likes use a server-hashed IP identifier. Authenticated likes use the account ID.

In the post editor, select text and use the member-only button, or write standalone markers:

```markdown
Public text
::: login
Signed-in readers can see this fragment.
:::
Public text again
```

Guests never receive the fragment from post APIs or feeds. An unclosed block stays hidden to the end of the document. Code-fence examples are preserved. Managed images referenced only inside a member block also require a live login. Do not put private material in a public Git repository, title, cover, description or publicly accessible third-party asset.

Under System settings → Media storage, configure an R2 binding or named S3-compatible channels. Set the endpoint, bucket, region, credentials and addressing style, save, test connectivity and choose the default upload bucket. You can choose a destination for images in posts and standalone pages, moments, albums, covers, banners, profile images and music. A temporary selection is shared across the current admin session without changing the global default. Each batch keeps its original destination. In the media library the same picker controls browsing and uploading. Disabled channels remain available for browsing. Uploads stop if the chosen bucket is unavailable.

The media library counts bucket objects separately from built-in presets. Changing the default destination leaves existing objects in place. Back up your Worker's `JWT_SECRET` securely and migrate encrypted settings before rotating it. The original storage credentials cannot be decrypted with a different key.

Presets cover AWS S3, R2 S3, Backblaze B2, DigitalOcean Spaces, Wasabi, Tencent COS S3 and MinIO; custom services must support AWS Signature V4 and ListObjectsV2. Use the endpoint and region from the provider's console. The endpoint must be a public HTTPS origin. Credentials are encrypted and never echoed. Existing bucket addressing is immutable: add a new channel to migrate, retain old channels for published assets, and disable old uploads if needed.

Keep buckets private and use dedicated credentials with ListBucket, GetObject, PutObject and DeleteObject permissions. Visitors receive short-lived local media URLs; the server applies hotlink and content access checks before reading storage. This limits direct bucket exposure, but cannot stop an authorized viewer from downloading public images. External comment image URLs remain governed by their original host.

Reference: [CloudFlare-ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed/blob/main/functions/upload/index.js), [Cloudflare S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/). Automated protocol tests do not replace connectivity tests against your provider with your own credentials.
