<script module lang="ts">
  declare const __SHIRINE_LOCK_SCENES__: string[];
  const scenes = typeof __SHIRINE_LOCK_SCENES__ === "undefined" ? [] : __SHIRINE_LOCK_SCENES__;

  // Use the same landscape in the list and detail. Never accept a media URL.
  function sceneFor(type: "album" | "post", id: string | number) {
    if (!scenes.length) return;
    let hash = type === "album" ? 0 : 2;
    for (const char of String(id)) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    return scenes[hash % scenes.length];
  }
</script>

<script lang="ts">
  let { itemType, previewId }: { itemType: "album" | "post"; previewId: string | number } = $props();
  const scene = $derived(sceneFor(itemType, previewId));
</script>

<span
  class="locked-preview"
  data-locked-preview={itemType}
  style:background-image={scene ? `url("${scene}")` : undefined}
  aria-hidden="true"
></span>

<style>
  .locked-preview {
    position: absolute;
    inset: 0;
    display: block;
    background: linear-gradient(145deg, #a8cbee, #c0bce9 52%, #ffcfb8) center / cover;
    background-position: center 72%;
    pointer-events: none;
    user-select: none;
  }
  .locked-preview::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(120deg, #f4fbff40, #f8f2ff18 58%, #ffecd53d);
  }
  :global(.dark) .locked-preview::after {
    background: linear-gradient(125deg, #818dce4d, #695e9726 50%, #b2a5cd29);
  }
</style>
