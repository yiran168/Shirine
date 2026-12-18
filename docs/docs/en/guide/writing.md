# Writing posts and moments

Open **Posts** or **Moments** in `/admin/`. The overview lists your recent working copies under **Continue writing**. Open a copy to compare changes before restoring it.

## Publish a post

1. Create a post and enter a title. Type `/` in the visual editor for commands or use the toolbar for headings, quotes, lists, tables, images and code.
2. Switch to source mode to edit Markdown. In split view the preview follows the source as you scroll. Use the chain button to turn this off. The outline jumps to headings without changing modes. Focus mode makes room for longer pieces. On phones you can also open the preview separately.
3. Set the cover, description, category and comma-separated tags. Choose [reading access](./permissions) for the post or select complete paragraphs for a [members-only section](./comments-storage). Comment permissions are independent.
4. Save a draft, check the preview and publish when ready. To keep the current public version available while revising it, save a private working copy.

### Formatting and media

- Import UTF-8 `.md`, `.markdown` or `.txt` files up to 1,000,000 bytes. The editor asks before replacing existing text. Markdown downloads include the current body. Keep separate copies of media files and publication settings.
- When the visual editor cannot preserve custom syntax, a member section or existing formatting, the document stays in Markdown source mode. You can still use the toolbar and preview. No bulk conversion is necessary.
- Specify a language on a fenced code block for syntax highlighting. Use a `mermaid` fence for diagrams. Write inline math with `$…$` or use separate `$$` lines for a display equation. The video tool accepts Bilibili and YouTube URLs or video IDs.
- Choose the bound private R2 bucket or a configured S3-compatible destination before uploading. Paste or drop images or search the media library. If the body changes during an upload, insert the saved file from the library to choose the right position.

## Publish a moment

The same composer handles new and existing moments. Add a mood, location, tags or photos. Drag photos or use the move buttons to reorder them. Each photo has its own optional caption, preserved when reordering or saving a draft. After pasting an image URL, add it and check the thumbnail.

Press `Ctrl/⌘ + S` to save a working copy. With the cursor in the moment body, press `Ctrl/⌘ + Enter` to submit using the current draft or publish setting. The shortcut does not publish from captions, location, tags or the AI dialog. Readers can share a link to a specific moment from its card.

Switching dashboard tabs keeps a new moment open in memory. With autosave on, leaving Moments triggers a save and pending uploads join the working copy when they finish. With autosave off, save manually before refreshing or signing out. If another window saved first, return to Moments and back up local edits before merging.

## Working copies, drafts and revisions

| Feature | What it stores | How to resume |
| --- | --- | --- |
| Working copy | Private to the current administrator for 30 days. One copy per post or moment, plus one each for a new post and a new moment | Autosave runs about 3.2 seconds after typing stops. You can also press `Ctrl/⌘ + S`. Wait for confirmation. Reopen to compare, restore or discard |
| Draft | A saved article or moment visible to administrators | Filter the list by draft and reopen it |
| Post history | The last 10 previous versions of the title, body, description, category, tags and cover | Compare versions and restore into the editor. Undo or save to apply the change to the post |

A moment working copy includes mood, location and photos. Restoring keeps the current permalink, access password, points, comment policy and publication settings. The serialized document is limited to 1,000,000 bytes. Files stay in storage. Media usage checks include working copies and post revisions.

If another tab already saved a change, download your Markdown before reopening the latest version and merging. Check for a successful save before closing the editor.

## Configure the optional AI assistant

Manual editing, preview and publishing work without AI credentials.

1. In **System settings**, open the AI model and endpoint controls. Enter a public HTTPS base URL for a Chat Completions compatible service, such as `https://api.example.com/v1`. Omit the generation path, query parameters and credentials.
2. Enter the provider key. Fetch and select a model or enter a model ID if the service lacks `/models`. Save the settings.
3. Open the assistant in the editor. Verify the destination host, source material and instructions. Use a public selection or clear the material to write from a topic. Adjust temperature and output length if needed.
4. Generate an outline, draft, title, summary or tags. Other tasks include polishing, extending, formatting, translating, reviewing and following custom instructions. Stop at any time. Review and edit the result before inserting, appending, replacing a selection or filling a field. Publishing is a separate manual step.

The assistant filters member sections, media addresses and common credential patterns. Drafts, restricted text and comments can require explicit consent. Review your material and instructions before sending them. Providers may retain data and charge for usage. If the source changed or a response or protected placeholder is incomplete, check the result and merge manually.

Uncheck **Enable AI writing assistant** and save to pause new requests and keep the saved key. Enable it again and save before fetching models or generating text. Use **Delete the key and disable the assistant on save** to remove the key.

The server encrypts the provider key using the site secret. Re-enter the appropriate key when changing endpoints or rotating `JWT_SECRET`. Keep keys out of URLs, screenshots, public configuration and article content.

## Check the published result

- Open a signed-out window to check images, code, math, comments and protected sections. Search includes titles, visible summaries, categories, tags and public body text. Restricted bodies and member sections are excluded from public body matches.
- Saving a post updates its search index. After an upgrade or a direct database import, open **Overview & Stats** to index older public posts in batches. You can leave and return to resume. Searches are read-only and may miss some older posts in large archives until indexing finishes.
- Test access again after a permission change. See [comment review and media usage](./comments-storage).
- The overview shows creation trends over 7 or 30 days in UTC+8. Posts and moments exclude current drafts, comments exclude deleted items and new users count reader accounts.
