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

The blog and admin panel show a transparent preview of the selected character. The Mao and Hiyori previews are still frames rendered from the official samples linked above. The complete model and textures remain on the external CDN.

The local preview gets priority. In a visible tab on a reported 4G connection with Data Saver off, model data and textures can download alongside the main stylesheet. If the browser reports a downlink estimate, it must be at least 3 Mbps for this early start. Unknown connections and lower estimates wait for the stylesheet. On 3G or slower connections the renderer starts the downloads. Selecting Data Saver also skips the early manifest request.

Mao uses one texture and Hiyori uses two. You can read, navigate, drag the preview or fill in forms during the transfer. Hiding a character while it loads cancels pending prefetches. Showing it again starts the selected model. A fully loaded character stays in memory on the current page and can return without another download.

Mao and Hiyori prefetch expressions, motions and related files in batches. The limit is 18 concurrent prefetches when the manifest uses HTTP/2 or HTTP/3, and 12 for other or unknown protocols. Data Saver in the palette or browser and connections of 3G or slower lower the limit to 5. The renderer may request a queued file directly when it needs it. The queue then skips that file.

Reloading with the character hidden or disabled skips model downloads. Switching models or closing a preview cancels pending prefetches. Custom models keep their own loading behavior. Filter the browser’s Network panel by `model3.json`, `.moc3` and `texture_` to check for one request per file on a normal first visit. External models still depend on the image host and network speed.

The character renders inside a same-origin iframe. On Cloudflare Pages, `/pio/packed/live2d-host-<hash>` combines the page and renderer in one request. The URL changes with the file contents so the browser can reuse unchanged versions. The development server uses `/pio/live2d-host.html`. The default model descriptor is `client/public/pio/models/NOIR/noir.model3.json`. Keep its textures, motions, physics and model files together. Use trusted scripts for the same-origin renderer.

The NOIR, Mao and Hiyori previews appear at the last saved position. You can drag a preview once the controls are ready, even while the model is downloading. Until then, you can click through the preview to use buttons and form fields. Keep dragging as the model takes over. Eye tracking and expressions start once the model is ready. Custom models become draggable after loading.

Tap the character or speech icon for dialogue. The two other buttons scroll to the top and hide the character. Hiding a loaded character or switching tabs pauses drawing. When you return, the character resumes only if it was visible. Use the star in the lower left to bring back a hidden character. The blog and the admin panel remember their positions and visibility separately.

If the model fails to load or stops responding during startup, select the circular arrow next to the character to retry. If the preview is missing, the arrow appears next to the star in the lower-left corner. Retrying reloads only the character and preserves your comment draft. The star still hides and restores the character.

If the character does not appear, check the setting for the current page, the restore button and the model requests in the browser. `Live2DPreload.astro` starts the frame. The frame reuses matching preset requests and cancels pending transfers on replacement or retry. If verification of the compressed NOIR model fails, it loads the original file. `Live2DControl.svelte` handles visibility, speech and dragging.

The development server and production build use `client/mascot-renderer.mjs` to compile advanced blend modes on first use. The original library stays intact. When upgrading it, run `bun test test/tier2-boundaries/mascot-renderer.test.ts` and verify the masking and blending of custom models in a browser.
