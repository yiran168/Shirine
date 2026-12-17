# Live2D controls

Enable the character separately for the public blog and the admin panel under system settings. The two settings are `live2dGuestEnabled` and `live2dAdminEnabled`.

- Use the translucent lower-left control to hide or restore the character in the current tab.
- Drag the character directly. The blog and the admin panel remember separate positions.
- The three icon buttons show a message, scroll to the top and hide the character.
- On your first visit, the character uses the left margin or the lower left of the banner when space allows. On small screens the character shrinks while the buttons keep their full touch targets.
- The character fades and lets clicks through when it overlaps text, gallery photos, post titles, the author avatar, social links, categories or music controls. Tap the lower-left button to bring it back for eight seconds and drag it to a new spot. If there is room there, it stays visible.
- On small screens the character steps aside while the comment editor is expanded.

## Assets and troubleshooting

The character renders inside a same-origin iframe. On Cloudflare Pages, it opens `/pio/live2d-host` directly to avoid a redirect. The development server uses `/pio/live2d-host.html`. The default model descriptor is `client/public/pio/models/NOIR/noir.model3.json`. Keep its textures, motions, physics and model files together. Use trusted scripts for the same-origin renderer.

The built-in character displays a transparent frame from its canvas, `noir-preview.webp`, while the interactive model loads. Set a separate descriptor URL for custom models to skip this preview. Refreshing a page with the character hidden or disabled skips the downloads.

If the character does not appear, check the setting for the current page, the restore button and the model requests in the browser. `Live2DPreload.astro` starts the frame. The frame preloads its own assets and falls back to the original model if verification of the compressed file fails. `Live2DControl.svelte` handles visibility, speech and dragging.

The development server and production build use `client/mascot-renderer.mjs` to compile advanced blend modes on first use. The original library stays intact. When upgrading it, run `bun test test/tier2-boundaries/mascot-renderer.test.ts` and verify the masking and blending of custom models in a browser.
