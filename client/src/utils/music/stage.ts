import type { TrackDescriptor } from "@/types/musicConfig";

export function formatTime(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,"0")}`;
}

export function filterPlaylist(playlist: readonly TrackDescriptor[], query: string) {
  const fold = (text: string) => text.normalize("NFKC").toLowerCase();
  const terms = fold(query).trim().split(/\s+/).filter(Boolean);
  return playlist.map((track, index) => ({ track, index })).filter(({ track }) => {
    if (!terms.length) return true;
    const text = fold(track.title + " " + (track.artist ?? ""));
    return terms.every(term => text.includes(term));
  });
}

// Only remember a same-tab in-site visit. No return URL is sent to a server.
let origin = "";
export function rememberRoomSource(event: MouseEvent) {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.currentTarget;
  if (!(link instanceof HTMLAnchorElement) || location.pathname === link.pathname) return;
  origin = location.pathname.startsWith("//") ? "" : location.pathname + location.search + location.hash;
}

export function roomSource() {
  return origin;
}
