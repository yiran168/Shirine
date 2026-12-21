import type { ResolvedMusicOptions } from "../../config/musicConfig";
import type { TrackDescriptor } from "../../types/musicConfig";

export const PROGRESS_KEY = "shirine-music-position-v1";
export type Progress = { list: string; track: string; seconds: number; duration?: number; online: boolean };

// A local equality key, never an authority to play a track. Avoid storing an ID
// supplied by a feed, a private URL, its query string or the playlist title.
function label(value:string) {
  let a=2166136261, b=5381;
  for (let i=0; i<value.length; i++) {
    const code=value.charCodeAt(i);
    a=Math.imul(a ^ code,16777619);
    b=(Math.imul(b,33) ^ code);
  }
  return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0");
}

export function listeningKey(track: TrackDescriptor) {
  if (track.remoteId) return label("online:"+track.remoteId);
  const path = track.source.split(/[?#]/,1)[0];
  const legacy = /^legacy-track-\d+$/.test(track.id) || track.id.startsWith("meting-");
  let identity = legacy ? [track.title,track.artist] : [track.id];
  if (path === "/api/music/url") {
    const query = new URLSearchParams(track.source.split("?")[1]);
    identity = identity.concat(query.get("server") || "", query.get("id") || "");
  }
  return label(JSON.stringify([...identity,path]));
}

export function listKey(config: ResolvedMusicOptions) {
  const remote = config.meting;
  return label(JSON.stringify([config.provider,remote?.server,remote?.type,remote?.id,
    remote?.api?.split(/[?#]/,1)[0],config.playlist.map(listeningKey).sort()]));
}

export function readProgress(storage:()=>Storage|null, list:string): Progress | null {
  try {
    const raw=storage()?.getItem(PROGRESS_KEY);
    if (!raw || raw.length>180) return null;
    const item = JSON.parse(raw);
    if (item?.list !== list) {
      storage()?.removeItem(PROGRESS_KEY);
      return null;
    }
    if (typeof item.track !== "string" || !/^[a-f\d]{16}$/.test(item.track) ||
        typeof item.online !== "boolean" || !Number.isFinite(item.seconds) || item.seconds<1 || item.seconds>86400) return null;
    // Older checkpoints only contain seconds. The duration is a UI hint
    // until metadata arrives and must never invalidate a usable checkpoint.
    if (!Number.isFinite(item.duration) || item.duration <= item.seconds || item.duration > 86400) delete item.duration;
    return item;
  } catch { return null; }
}

export function saveProgress(storage:()=>Storage|null, progress:Progress|null) {
  try {
    if (progress) storage()?.setItem(PROGRESS_KEY,JSON.stringify(progress));
    else storage()?.removeItem(PROGRESS_KEY);
  } catch { /* Listening without persistence still works. */ }
}
