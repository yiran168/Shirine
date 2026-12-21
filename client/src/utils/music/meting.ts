import type {
	MetingMusicConfig,
	TrackDescriptor,
} from "../../types/musicConfig.ts";

export const DEFAULT_METING_API =
	"https://api.i-meto.com/meting/api?server=:server&type=:type&id=:id&r=:r";
export const DEFAULT_METING_SERVER = "netease";
export const DEFAULT_METING_TYPE = "playlist";

export interface RawMetingSong {
	id?: number | string;
	name?: string;
	title?: string;
	artist?: string | string[];
	author?: string;
	duration?: number | string;
	dt?: number | string;
	time?: number | string;
	length?: number | string;
	pic?: string;
	cover?: string;
	picture?: string;
	img?: string;
	picUrl?: string;
	al?: { picUrl?: string; name?: string };
	album?: { picUrl?: string; name?: string };
	url?: string;
	lrc?: string;
}

/**
 * 根据 Meting 配置组装请求 URL。若 ID 为空则返回 null。
 */
export function buildMetingUrl(config: MetingMusicConfig): string | null {
	const id = config.id?.trim();
	if (!id) return null;

	const api = config.api?.trim() || DEFAULT_METING_API;
	let server = (config.server?.trim() || DEFAULT_METING_SERVER).toLowerCase();
	if (server === "qq") server = "tencent";
	const type = config.type?.trim() || DEFAULT_METING_TYPE;
	const random = Date.now().toString();

	return api
		.replace(":server", encodeURIComponent(server))
		.replace(":type", encodeURIComponent(type))
		.replace(":id", encodeURIComponent(id))
		.replace(":auth", "")
		.replace(":r", random);
}

/**
 * 将 Meting API 单曲响应清洗并转换为标准的 TrackDescriptor。
 */
export function parseMetingSong(
	song: RawMetingSong,
	index: number,
	server = DEFAULT_METING_SERVER,
): TrackDescriptor | null {
	if (!song || typeof song !== "object") return null;

	const name = song.name ?? song.title;
	if (typeof name !== "string" || !name.trim() || typeof song.url !== "string") return null;
	const title = name.trim();
	let source = song.url.trim();
	if (!/^(?:https?:\/\/|\/(?!\/))/i.test(source)) return null;
	if (source.startsWith("http://")) {
		source = "https://" + source.slice(7);
	}

	let rawId = song.id !== undefined && song.id !== null ? String(song.id).trim() : "";
	if (!rawId && song.url) {
		const match = /[?&]id=([^&]+)/.exec(song.url);
		if (match) rawId = match[1];
	}

	const id = rawId
		? `meting-${server}-${rawId}`
		: `meting-${server}-${index}`;

	const artists = song.artist ?? song.author;
	const artist = typeof artists === "string" ? artists.trim() || undefined :
		Array.isArray(artists) ? artists.filter(item => typeof item === "string").join(" / ") || undefined : undefined;
	const picture = (
		song.pic ??
		song.cover ??
		song.picture ??
		song.img ??
		song.picUrl ??
		song.al?.picUrl ??
		song.album?.picUrl ??
		""
	);
	let cover = typeof picture === "string" && /^(?:https?:\/\/|\/(?!\/))/i.test(picture.trim()) ? picture.trim() : undefined;
	if (cover && cover.startsWith("http://")) {
		cover = "https://" + cover.slice(7);
	}

	const rawDuration = song.duration ?? song.dt ?? song.time ?? song.length;
	let duration: number | undefined;
	if (typeof rawDuration === "number" && Number.isFinite(rawDuration)) {
		if (rawDuration > 0) {
			duration = rawDuration > 10000 ? Math.floor(rawDuration / 1000) : Math.floor(rawDuration);
		}
	} else if (typeof rawDuration === "string") {
		const str = rawDuration.trim();
		if (str.includes(":")) {
			const parts = str.split(":").map((p) => Number.parseInt(p, 10));
			if (parts.every((p) => Number.isFinite(p))) {
				if (parts.length === 2) {
					const secs = parts[0] * 60 + parts[1];
					if (secs > 0) duration = secs;
				} else if (parts.length === 3) {
					const secs = parts[0] * 3600 + parts[1] * 60 + parts[2];
					if (secs > 0) duration = secs;
				}
			}
		}
		if (duration === undefined) {
			const parsed = Number.parseInt(str, 10);
			if (Number.isFinite(parsed) && parsed > 0) {
				duration = parsed > 10000 ? Math.floor(parsed / 1000) : parsed;
			}
		}
	}
	if (duration !== undefined && duration <= 0) {
		duration = undefined;
	}

	const remoteId = server + ":" + (rawId || JSON.stringify([title, artist, source.split(/[?#]/, 1)[0]]));
	const lrc = typeof song.lrc === "string" ? song.lrc.trim() : "";
	const inlineLyrics = lrc.length <= 65536 && /^\s*\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\]/m.test(lrc) ? lrc : undefined;
	const query = new URLSearchParams({ server, id: rawId });
	if (lrc.startsWith("https://")) {
		try {
			const resource = new URL(lrc);
			const resolver = METING_APIS.slice(0, 2).findIndex(api => new URL(api).origin === resource.origin);
			const auth = resource.searchParams.get("auth");
			if (resolver >= 0 && resource.searchParams.get("id") === rawId &&
				resource.searchParams.get("type") === "lrc" && auth && /^[a-zA-Z0-9]{1,128}$/.test(auth)) {
				query.set("auth", auth);
				query.set("endpoint", String(resolver));
			}
		} catch { /* The track is still playable. */ }
	}
	const lyricsId = /^(netease|tencent|kugou)$/.test(server) && /^[a-zA-Z0-9_-]{1,100}$/.test(rawId) ? query.toString() : undefined;

	return Object.freeze({
		id, remoteId, inlineLyrics, lyricsId,
		title,
		source,
		artist,
		cover,
		duration,
	});
}

export const METING_APIS = [
	"https://api.i-meto.com/meting/api?server=:server&type=:type&id=:id&r=:r",
	"https://api.injahow.cn/meting/?server=:server&type=:type&id=:id&r=:r",
	"https://meting.qjcloud.cn/api?server=:server&type=:type&id=:id&r=:r",
];

function resolveMetingApiUrl(
	template: string,
	server: string,
	type: string,
	id: string,
	random: string,
): string {
	let tpl = template.trim();
	if (!tpl.includes(":server") && !tpl.includes(":id")) {
		tpl = tpl.replace(/\/+$/, "");
		tpl = `${tpl}?server=:server&type=:type&id=:id&r=:r`;
	}
	return tpl
		.replace(":server", encodeURIComponent(server))
		.replace(":type", encodeURIComponent(type))
		.replace(":id", encodeURIComponent(id))
		.replace(":auth", "")
		.replace(":r", random);
}

/**
 * 从 Meting API 异步获取并解析曲目列表。
 */
export async function fetchMetingTracks(
	config: MetingMusicConfig,
	customFetch: typeof fetch = fetch,
): Promise<readonly TrackDescriptor[]> {
	let server = (config.server?.trim() || DEFAULT_METING_SERVER).toLowerCase();
	if (server === "qq") server = "tencent";
	const type = config.type || DEFAULT_METING_TYPE;
	const id = config.id?.trim();
	if (!id) return [];

	const candidates = typeof window !== "undefined" && !config.api
		? ["/api/music/playlist?server=:server&id=:id"]
		: [...new Set(config.api ? [config.api, ...METING_APIS] : METING_APIS)];

	let receivedList = false;
	for (const apiTemplate of candidates) {
		const random = Date.now().toString();
		const url = resolveMetingApiUrl(apiTemplate, server, type, id, random);

		try {
			const response = await customFetch(url, { signal: AbortSignal.timeout(url.startsWith("/api/") ? 12000 : 5000) });
			if (!response.ok) continue;

			const data = (await response.json()) as RawMetingSong[];
			if (!Array.isArray(data)) continue;
			receivedList = true;
			if (!data.length) continue;

			const tracks: TrackDescriptor[] = [];
			const seenIds = new Set<string>();

			for (let i = 0; i < data.length; i++) {
				const track = parseMetingSong(data[i], i, server);
				if (track && !seenIds.has(track.id)) {
					seenIds.add(track.id);
					tracks.push(track);
				}
			}

			if (tracks.length > 0) {
				return Object.freeze(tracks);
			}
		} catch {
			// Try next candidate endpoint
		}
	}
	// A temporarily unavailable feed says nothing about a saved song.
	if (!receivedList) throw new Error("Playlist unavailable");
	return [];
}
