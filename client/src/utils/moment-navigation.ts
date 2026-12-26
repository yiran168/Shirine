import { normalizeUiLanguage } from "../i18n/translation";
import { url } from "./url-utils";
import { legacyMoment, momentLink } from "./moment-link";

type Position = { id:number; top:number; count:number; row:number; loaded:number };
type Trail = Position & { path:string; index?:number };
let opening: Trail | undefined;

// A pre-permalink link can point beyond the first batch. Preserve the initial
// document and replace its history entry so Back never returns to a redirect.
export function linkedDetail(hash:string,params:URLSearchParams,loaded:readonly {id:string;dbId?:number}[]) {
	const linked=legacyMoment(hash);
	if (!linked || loaded.some(row=>linked.fragment ? row.dbId===linked.id : row.id===String(linked.id))) return;
	const lang=normalizeUiLanguage(params.get("lang"));
	return momentLink(linked.id)+(lang ? "?lang="+encodeURIComponent(lang) : "")+linked.fragment;
}

export function openLinkedDetail(target:string,signal:AbortSignal) {
	const origin=location.href;
	const go=()=>{
		if (signal.aborted || location.href!==origin) return;
		if (window.swup) {
			window.swup.navigate(target,{history:"replace",animate:false,cache:{read:false,write:false}});
		} else location.replace(target);
	};
	if (window.swup) return go();
	// The timeline island may hydrate just before the navigation module.
	const fallback=window.setTimeout(go,250);
	const cancel=()=>clearTimeout(fallback);
	signal.addEventListener("abort",cancel,{once:true});
	document.addEventListener("swup:enable",()=>{cancel();go();},{once:true,signal});
}

// Rebuild the link from the four list controls. Never accept a destination,
// media URL, grant, fragment or rendered content from a query parameter.
export function timelinePath(source: URLSearchParams) {
	const params = new URLSearchParams();
	const lang = normalizeUiLanguage(source.get("lang"));
	if (lang) params.set("lang",lang);
	for (const name of ["category","q","tag"]) {
		const value = source.get(name);
		if (value && value.length <= 512) params.set(name,value);
	}
	return url("/moments/") + (params.size ? "?" + params : "");
}

export function validTrail(value: unknown): value is Trail {
	if (!value || typeof value !== "object") return false;
	const x = value as Trail;
	return typeof x.path === "string" && x.path.startsWith(url("/moments/")) && x.path.length <= 19000
		&& x.path === timelinePath(new URLSearchParams(x.path.split("?")[1] || ""))
		&& Number.isSafeInteger(x.id) && x.id > 0 && Number.isFinite(x.top) && Math.abs(x.top) < 50000
		&& Number.isSafeInteger(x.row) && x.row >= 0 && x.row < x.count
		&& Number.isSafeInteger(x.count) && x.count > 0 && x.count <= x.loaded
		&& Number.isSafeInteger(x.loaded) && x.loaded <= 100000;
}

// Swup reads state.url on popstate. Updating only the address bar causes
// the previous filter to be rendered under the new URL.
export function replaceTimeline(search: string) {
	const address = location.pathname + (search ? "?" + search : "") + location.hash;
	if (location.pathname + location.search + location.hash === address && history.state?.url === address) return;
	const state = { ...history.state, url:address };
	if (state.shirineMoment?.path !== timelinePath(new URLSearchParams(search))) delete state.shirineMoment;
	history.replaceState(state,"",address);
}

export function rememberTimeline(event:MouseEvent, id:number, row:number, count:number, loaded:number) {
	if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
	const link = event.currentTarget;
	if (!(link instanceof HTMLAnchorElement) || link.pathname !== momentLink(id)) return;
	const path = timelinePath(new URLSearchParams(location.search));
	const trail = {id,row,count,loaded,top:link.getBoundingClientRect().top,path,index:history.state?.index};
	if (!validTrail(trail)) return;
	history.replaceState({...history.state, url:path, shirineMoment:trail},"",path);
	opening = trail;
}

export function listPosition() {
	const trail:unknown = history.state?.shirineMoment;
	return !location.hash && validTrail(trail) && trail.path === timelinePath(new URLSearchParams(location.search))
		? trail : undefined;
}

export function detailOrigin(id?:number) {
	const trail:unknown = history.state?.shirineOrigin ?? opening;
	opening = undefined;
	if (!validTrail(trail) || trail.id !== id || location.pathname !== momentLink(id)
		|| !Number.isSafeInteger(trail.index) || history.state?.index !== Number(trail.index)+1) return;
	history.replaceState({...history.state,shirineOrigin:trail},"");
	return trail;
}

export function returnToList(event: MouseEvent) {
	if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
	const trail = history.state?.shirineOrigin;
	if (!validTrail(trail) || !Number.isSafeInteger(trail.index) || history.state.index !== Number(trail.index)+1
		|| location.pathname !== momentLink(trail.id) || history.length < 2) return;
	event.preventDefault();
	event.stopPropagation();
	history.back();
}

// Use the card link as the anchor instead of a document offset. Stop as soon
// as the reader interacts, even if an image above it is still settling.
export function restorePosition(anchor: HTMLAnchorElement, top:number, signal:AbortSignal) {
	const stop = new AbortController();
	const align = () => {
		if (stop.signal.aborted || !anchor.isConnected || signal.aborted) return;
		const distance = anchor.getBoundingClientRect().top - Math.max(0,Math.min(top,window.innerHeight-48));
		if (Math.abs(distance)>1) window.scrollBy({top:distance,behavior:"instant"});
	};
	const observer = new ResizeObserver(align);
	const close = () => { observer.disconnect(); stop.abort(); clearTimeout(timeout); };
	const timeout = window.setTimeout(close,1300);
	for (const event of ["wheel","touchstart","keydown","pointerdown"]) {
		window.addEventListener(event,close,{once:true,passive:true,signal:stop.signal});
	}
	signal.addEventListener("abort",close,{once:true,signal:stop.signal});
	observer.observe(anchor.closest(".moment-section__list") ?? anchor);
	requestAnimationFrame(() => {
		align();
		if (!stop.signal.aborted && anchor.isConnected) anchor.focus({preventScroll:true});
		requestAnimationFrame(align);
	});
}
