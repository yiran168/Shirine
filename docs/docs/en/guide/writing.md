# Writing posts and moments

Open **Posts** or **Moments** in `/admin/`. The overview lists your recent working copies under **Continue writing**. Open a copy to compare changes before restoring it.

Bookmark `/admin/write/post/new/` or `/admin/write/moment/new/` to open a dedicated writing page after sign-in. An existing document uses its numeric ID in place of `new`. The URL contains no unsaved text. Press `Ctrl/⌘ + S` and wait for confirmation before leaving.

Long titles wrap. Press Enter to move into the body. The text grows with the document so you can scroll from the title to the last line. Switching views or entering focus mode keeps your place within the current section when possible.

## Publish a post

1. Create a post and enter a title. Type `/` in the visual editor for commands or use the toolbar for headings, quotes, lists, tables, images and code.
2. Switch to source mode to edit Markdown. In split view the preview follows the source as you scroll. Use the chain button to turn this off. The outline jumps to headings without changing modes. Focus mode makes room for longer pieces. On phones you can also open the preview separately.
3. Set the cover, description, category and comma-separated tags. Choose [reading access](./permissions) for the post or select complete paragraphs for a [members-only section](./comments-storage). Comment permissions are independent.
4. Save a draft, check the preview and publish when ready. To keep the current public version available while revising it, save a private working copy.

### Formatting and media

Open **Syntax Manual → Post editor** and select an example from the outline. On a phone, tap **Outline** to expand the list. Copy an example into the Markdown source, or open its preview in the manual. The example for a members-only section shows both guest and signed-in views. Opening a video preview contacts the video provider.

**Legacy templates** keeps examples from the static build. When publishing in the dashboard, set the title, cover and reading access in the publishing panel. Pasting front matter or file includes into the body will not import settings or read files.

- Import UTF-8 `.md`, `.markdown` or `.txt` files up to 1,000,000 bytes. The editor asks before replacing existing text. Markdown downloads include the current body. Keep separate copies of media files and publication settings.
- When the visual editor cannot preserve custom syntax, a member section or existing formatting, the document stays in Markdown source mode. You can still use the toolbar and preview. No bulk conversion is necessary.
- Specify a language on a fenced code block for syntax highlighting. Use a `mermaid` fence for diagrams. Write inline math with `$…$` or use separate `$$` lines for a display equation. The video tool accepts Bilibili and YouTube URLs or video IDs.
- Choose the bound private R2 bucket or a configured S3-compatible destination before uploading. Paste or drop images or search the media library. If the body changes during an upload, insert the saved file from the library to choose the right position.

### Insert playable audio

1. To use your own audio, upload it to the selected destination in the media library. MP3, WAV, FLAC, OGG, AAC and M4A files up to 50 MiB each are accepted. Playback depends on the browser's codec support.
2. Place the cursor in the body of a post, moment or page. Open **Choose from library → Audio**. Search and preview tracks in **Storage** or **Built-in media**. Select up to eight clips in order.
3. Choose **Insert selected audio** and check the preview. Covers and image galleries still accept images only. Playing an embedded clip pauses site music.

In source mode put each player on its own line. The bracketed label is shown to readers. The library stores a stable site path so that the draft can outlive a temporary signature.

```markdown
:audio-reader[Listen]{src="/assets/audio/Baka.wav"}
```

## Manage post tags

Go to **Posts → Manage tags**. A new tag is available in this dashboard session. Save a post with the tag to keep it. Renaming or removing a tag updates each affected post in turn, preserving its body. If another window changed a post’s tags, the update stops and shows how many posts were saved. Review the refreshed list before updating the remaining posts.

## Publish a moment

Choose **New moment** or **Edit** in the Moments list. Both open a dedicated writing page. Returning to the list preserves your filter when you edit an existing moment. Add a mood, location, tags or photos. Drag photos or use the move buttons to reorder them. Each photo has its own optional caption, preserved when reordering or saving a draft. After pasting an image URL, add it and check the thumbnail.

Press `Ctrl/⌘ + S` to save a working copy. With the cursor in the moment body, press `Ctrl/⌘ + Enter` to submit using the current draft or publish setting. The shortcut does not publish from captions, location, tags or the AI dialog. Readers can share a link to a specific moment from its card.

Use the back arrow in the header or your browser’s Back button. Cancel the discard prompt to keep editing. Wait for uploads and submissions to finish. After a reload you can compare a saved working copy and restore it. With autosave disabled, save your copy manually before leaving.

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
