# Writing posts and moments

Open **Posts** or **Moments** in `/admin/`. The overview lists your recent working copies under **Continue writing**. Open a copy to compare changes before restoring it.

Bookmark `/admin/write/post/new/` or `/admin/write/moment/new/` to open a dedicated writing page after sign-in. An existing document uses its numeric ID in place of `new`. The URL contains no unsaved text. Press `Ctrl/⌘ + S` and wait for confirmation before leaving.

When you return to a list, it keeps your search, category, tag and page, then refreshes the entry you edited. Select **Posts** or **Moments** in the sidebar again to load new entries from other editors. Direct writing links fetch a single document. You can start typing while the tag suggestions load.

If a photo or video cannot be read, the original moment is still stored. Export a [content backup](./publishing) and check the image addresses and video positions. If your account changed in another tab, copy any unsaved edits before refreshing the page to confirm your identity.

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

## Import a Markdown folder

In Posts, choose **Import Markdown**. Select a UTF-8 `.md` or `.markdown` file and its images, or choose a folder. Pick one article if the folder contains several. A level-one heading takes precedence over the YAML `title`, followed by the filename. Front matter can supply `description`, `category`, `tags` and `image` or `cover`.

Review the image list and select a bucket. Duplicate images upload once. External links are retained by default. If you choose to copy them, the browser needs HTTPS images that allow cross-origin reads. Resolve missing files, ambiguous names and format errors before creating the draft. Stopping leaves uploaded images intact. Retrying in the same session reuses successful uploads.

Each source document and image can be up to 10 MiB. The importer checks up to 250 image items. The working copy must fit within 1 MB after replacing images. This creates a new draft. The editor toolbar also offers a separate option to replace the current body.

## Organize categories and tags

Posts and Moments each have their own category and tag manager with usage counts. Select a name to filter the list. Fill missing categories or tags in bulk from the uncategorized or untagged row.

Preview changes to published entries and drafts before renaming, merging or removing a label. Merging into an existing name removes duplicates. Removing a label preserves the body and personal working copies. You can pause after the current entry. If another editor changes an entry, review the remaining items before resuming. Completed changes are retained.

## Edit long posts and publish changes

Open an existing post from the avatar menu while reading. Select text to format it with the floating toolbar. In visual mode, choose a table size and add or remove rows or columns from a cell. Set a cover focus and check both desktop and phone previews.

Compare changes with the live version before publishing an update. Review the warning when widening access or removing a members-only section. If another editor has updated the post, keep a local copy and merge your changes with the new version.

## Publish a moment

Choose **New moment** or **Edit** in the Moments list. Both open a dedicated writing page. Returning to the list preserves your filter when you edit an existing moment. Add a mood, location, category, tags or photos. Drag photos or use the move buttons to reorder them. Each photo has its own optional caption, preserved when reordering or saving a draft. After pasting an image URL, add it and check the thumbnail.

Press `Ctrl/⌘ + S` to save a working copy. With the cursor in the moment body, press `Ctrl/⌘ + Enter` to submit using the current draft or publish setting. The shortcut does not publish from captions, location, tags or the AI dialog. Readers can share a link to a specific moment from its card.

Use the back arrow in the header or your browser’s Back button. Cancel the discard prompt to keep editing. Wait for uploads and submissions to finish. After a reload you can compare a saved working copy and restore it. With autosave disabled, save your copy manually before leaving.

Add up to six Bilibili or YouTube video cards to a moment. Set their titles and covers, then drag the cards between photos or use the move buttons. Working copies keep captions and the media order. Players load on request.

Use the lock in the moment editor to make selected text visible to signed-in readers. Only the public text appears in previews, discussion titles and feeds. Keep private images inline within the protected paragraph. Separately attached photos and videos are public by default. Avoid reusing previously published URLs for private content.

Each moment has a permalink such as `/moments/42/`. Select its timestamp, open a notification or follow the feed at `/moments/rss.xml` to reach the entry. A copied comment link opens the specific reply.

After opening a moment from the list in the same tab, use the page’s back link or the browser’s Back button to restore the query, category, tag, number of visible entries and reading position. Scroll or tap to stop automatic positioning. Following a shared link directly takes you back to the main list.

## Working copies, drafts and revisions

| Feature | What it stores | How to resume |
| --- | --- | --- |
| Working copy | Private to the current administrator for 30 days. One copy per post or moment, plus one each for a new post and a new moment | Autosave runs about 3.2 seconds after typing stops. You can also press `Ctrl/⌘ + S`. Wait for confirmation. Reopen to compare, restore or discard |
| Draft | A saved article or moment visible to administrators | Filter the list by draft and reopen it |
| Post history | The last 10 previous versions of the title, body, description, category, tags and cover | Compare versions and restore into the editor. Undo or save to apply the change to the post |

A moment working copy includes mood, location and photos. Restoring keeps the current permalink, access password, points, comment policy and publication settings. The serialized document is limited to 1,000,000 bytes. Files stay in storage. Media usage checks include working copies and post revisions.

If another tab already saved a change, download your Markdown before reopening the latest version and merging. Check for a successful save before closing the editor.

## Review a change together

1. Edit a published post and open **Shared revision**. Choose a reviewer and submit the changes. Each post has one shared revision at a time. Personal working copies stay private.
2. In the overview, open **Awaiting my review** and select the status next to a title. Compare the proposed title, summary, body, cover, category and tags against the live article. To request changes, add a note and return it.
3. The author opens **Returned to me**, reads the note and loads the proposed text into the editor. Save any other local changes first. Make the edits and resubmit the revised text.
4. The reviewer checks the differences and confirms publication. The previous version stays online until approval. The link, pinned state and access rules stay in place.

| Assignment | Who can see the proposal | Who can approve or return it |
| --- | --- | --- |
| Unassigned, including previous revisions awaiting review | Editors, managers and the owner | Managers and the owner |
| Assigned | Author, designated reviewer and owner | Designated reviewer |

The author or site owner can select another reviewer and choose **Update assignment**. This preserves the text, author, feedback and status. Older tabs must reload before making decisions. If a reviewer loses manager access or their account is disabled or removed, the revision stays assigned until the author or owner chooses another active manager or explicitly clears the assignment.

If the live post or another revision changed, reopen it and merge the changes. Discarding the shared revision leaves the live post and private working copy intact. This optional process preserves existing direct publishing permissions.

## Configure the optional AI assistant

Manual editing, preview and publishing work without AI credentials.

1. In **System settings**, open the AI model and endpoint controls. Enter a public HTTPS base URL for a Chat Completions compatible service, such as `https://api.example.com/v1`. Omit the generation path, query parameters and credentials.
2. Enter the provider key. Fetch and select a model or enter a model ID if the service lacks `/models`. Save the settings.
3. Open the assistant in the editor. Verify the destination host, source material and instructions. Use a public selection or clear the material to write from a topic. Adjust temperature and output length if needed.
4. Generate an outline, draft, title, summary or tags. Other tasks include polishing, extending, formatting, translating, reviewing and following custom instructions. Stop at any time. Review and edit the result before inserting, appending, replacing a selection or filling a field. Publishing is a separate manual step.

In both posts and moments, **Suggest tags** fills only the tag field. **Apply to editor** replaces the existing tags and leaves the body intact. Add any tags you want to keep to the comma-separated suggestions first. **Undo AI edit** restores the previous tags. If generation stops early, generate again before applying the result.

The assistant filters member sections, media addresses and common credential patterns. Drafts, restricted text and comments can require explicit consent. Review your material and instructions before sending them. Providers may retain data and charge for usage. If the source changed or a response or protected placeholder is incomplete, check the result and merge manually.

Uncheck **Enable AI writing assistant** and save to pause new requests and keep the saved key. Enable it again and save before fetching models or generating text. Use **Delete the key and disable the assistant on save** to remove the key.

The server encrypts the provider key using the site secret. Re-enter the appropriate key when changing endpoints or rotating `JWT_SECRET`. Keep keys out of URLs, screenshots, public configuration and article content.

For longer edits, review changes by paragraph and select the suggestions to apply. Check code, formulas, media and members-only sections. You can apply suggested categories and tags alongside a post title and description or a moment's mood. Use the separate [AI workbench](./workbench) to authorize direct publishing.

### Cite material in an AI draft

Choose the topic-to-draft task for a post or moment and open **Sources**. Supply up to five titles, excerpts of up to 2,000 characters each and optional public HTTPS links. Only use material you may share with the selected provider. Keep credentials and expiring download links out of these fields.

The editor sends only the titles and excerpts of the sources to the provider. It keeps source URLs locally without requesting them and adds references to the completed draft. Each numbered marker corresponds to an entry. The assistant strips links added by the model in prose and flags the affected passages for review. Fenced code is preserved. Check every claim against the original, including paragraphs flagged for verification or citing an unknown number. Closing the assistant clears the source list. Applied text and links become part of your draft.

## Check the published result

- Open a signed-out window to check images, code, math, comments and protected sections. Search includes titles, visible summaries, categories, tags and public body text. Restricted bodies and member sections are excluded from public body matches.
- Saving a post updates its search index. After an upgrade or a direct database import, open **Overview & Stats** to index older public posts in batches. You can leave and return to resume. Searches are read-only and may miss some older posts in large archives until indexing finishes.
- Test access again after a permission change. See [comment review and media usage](./comments-storage).
- The overview shows creation trends over 7 or 30 days in UTC+8. Posts and moments exclude current drafts, comments exclude deleted items and new users count reader accounts.
