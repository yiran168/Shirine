<script lang="ts">
  const paths = {
    home: "M10 6l-6 6 6 6M4 12h16",
    go: "M9 5l7 7-7 7",
    arrow: "M6 18 18 6M7 6h11v11",
    tools: "M12 5v14M5 12h14",
    refresh: "M20 12a8 8 0 1 1-2-5.4L20 9M20 4v5h-5",
    controls: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
    article: "M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M8 16l1-4L18 3a2 2 0 0 1 3 3l-9 9-4 1Z",
    moment: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0M19 3v4M17 5h4",
    comment: "M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-6 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3ZM8 9h8M8 13h5",
    member: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 20v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1",
    activity: "M3 10a9 9 0 1 1 1.4 7M3 5v5h5m4-3v5l3 2",
    pause: "M8 5v14M16 5v14",
    close: "M6 6l12 12M18 6 6 18",
    confirm: "m4 12 5 5L20 6",
    next: "M4 12h16m-7-7 7 7-7 7",
    empty: "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 6h6m-6 4h4",
    model: "m4 7 8-4 8 4v10l-8 4-8-4V7Zm0 0 8 4 8-4m-8 4v10",
    shield: "m12 3 8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6l8-3Zm-4 9 3 3 5-6",
  };
  let { name,size=18 }:{name:keyof typeof paths;size?:number}=$props();
</script>
<svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name]} />
</svg>
