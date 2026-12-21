# Live2D controls

Enable the character separately for the public blog and the admin panel under system settings. The two settings are `live2dGuestEnabled` and `live2dAdminEnabled`.

- Use the translucent lower-left control to hide or restore the character in the current tab.
- Drag the character directly. The blog and the admin panel remember separate positions.
- The three icon buttons show a message, scroll to the top and hide the character.
- On your first visit, the character uses the left margin or the lower left of the banner when space allows. On small screens the character shrinks while the buttons keep their full touch targets.
- The character stays visible on the blog and admin panel when you scroll, open comments, play music or fill in a form. If it covers content, drag it to another spot or hide it using the star in the lower-left corner or the close icon beside the character. When you bring it back, it stays visible until you hide it again.
- The admin panel places the character in the lower-right corner by default. On small screens the character shrinks and the three buttons keep their full touch targets.

## Preview and switch models

1. In system settings, select a row in the model library and preview it. Wait for the character to appear. Previewing leaves the current site unchanged.
2. For a custom model, add a name and a manifest such as `/pio/models/MyModel/MyModel.model3.json`. External files need HTTPS and cross-origin access. Use public assets without storage credentials or temporary signatures.
3. Save to apply the model to both surfaces. Visibility switches stay independent. Other tabs in the same browser update automatically. Refresh on other devices. Removing the active model and saving restores NOIR.
4. NOIR is served locally. Hiyori and Mao load from the [official sample collection](https://github.com/Live2D/CubismWebSamples/tree/ed1e0b714826d92469b9e51cacc3346f4e393f03/Samples/Resources) via a CDN. Review the [sample terms](https://www.live2d.com/en/learn/sample/model-terms/) before use. This content uses sample data owned and copyrighted by Live2D Inc.

An unavailable external model temporarily falls back to NOIR. Use the circular arrow to retry the saved model. Slow connections can take longer, especially on the first visit.

## Assets and troubleshooting

For Mao and Hiyori, the public site and dashboard start the manifest and low-priority image requests as the page loads. Mao uses one texture and Hiyori uses two. The renderer reuses each image even if it is still downloading. If the browser reports a 3G or slower connection, images wait for the manifest. Data Saver also skips the early manifest request.

Reloading with the character hidden or disabled skips model downloads. Admin previews and custom models keep their own loading behavior. Filter the browser’s Network panel by `model3.json` and `texture_` to check for one request per file on a normal first visit. External models still depend on the image host and network speed.

The character renders inside a same-origin iframe. On Cloudflare Pages, it opens `/pio/live2d-host` directly to avoid a redirect. The development server uses `/pio/live2d-host.html`. The default model descriptor is `client/public/pio/models/NOIR/noir.model3.json`. Keep its textures, motions, physics and model files together. Use trusted scripts for the same-origin renderer.

Drag the built-in character as soon as the transparent preview, `noir-preview.webp`, appears. If it covers the image URL field in a comment, drag it aside. You can keep dragging as the model takes over and the three controls appear. Custom models become draggable once loaded. Refreshing a page with the character hidden or disabled skips the downloads.

If the model fails to load or stops responding during startup, select the circular arrow next to the character to retry. If the preview is missing, the arrow appears next to the star in the lower-left corner. Retrying reloads only the character and preserves your comment draft. The star still hides and restores the character.

If the character does not appear, check the setting for the current page, the restore button and the model requests in the browser. `Live2DPreload.astro` starts the frame. The frame preloads its own assets and falls back to the original model if verification of the compressed file fails. `Live2DControl.svelte` handles visibility, speech and dragging.

The development server and production build use `client/mascot-renderer.mjs` to compile advanced blend modes on first use. The original library stays intact. When upgrading it, run `bun test test/tier2-boundaries/mascot-renderer.test.ts` and verify the masking and blending of custom models in a browser.
