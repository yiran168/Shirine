# Live2D controls

Enable the character separately for the public blog and the admin panel under system settings. The two settings are `live2dGuestEnabled` and `live2dAdminEnabled`.

- Use the translucent lower-left control to hide or restore the character in the current tab.
- Drag the character directly. The blog and the admin panel remember separate positions.
- The three icon buttons show a message, scroll to the top and hide the character.
- On small screens the character steps aside while the comment editor is expanded.

## Assets and troubleshooting

The character renders inside a same-origin iframe at `/pio/live2d-host.html`. The default model descriptor is `client/public/pio/models/NOIR/noir.model3.json`. Keep its textures, motions, physics and model files together. Use trusted scripts for the same-origin renderer.

If the character does not appear, check the setting for the current page, the restore button and the model's requests in the browser. `Live2DPreload.astro` lists the initial assets and `Live2DControl.svelte` handles visibility, speech and dragging.
