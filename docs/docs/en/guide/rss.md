# RSS, Atom and sitemaps

Choose **RSS** or **Atom** in the footer to preview recent posts and copy a feed URL. Paste it into a compatible reader to subscribe.

| Path | Content |
| --- | --- |
| `/rss/` and `/atom/` | Instructions, preview and copy controls |
| `/rss.xml` and `/atom.xml` | Machine-readable feeds |
| `/robots.txt` | Sitemap discovery |
| `/sitemap-index.xml` | Index linking to `/sitemap-0.xml` and subsequent pages |

Feeds use the current domain and take the site title and subtitle from the blog settings. Copy the new URL after moving to a custom domain. Feeds always use anonymous content. Drafts stay unpublished. Restricted posts can show a locked title, link and notice. Members-only sections stay out of feed bodies.

The sitemap reads anonymous metadata for internal navigation, public posts, public albums and published custom pages. It excludes password-, login- and points-restricted posts and albums. A public article with a members-only section can still be indexed.

`/rss.xml`, `/atom.xml` and `/llms-full.txt` export anonymous batches of up to 100 posts. Larger entries can reduce the batch size. Follow the `rel="next"` URL in the `Link` response header or the continuation link in the feed or text file.
