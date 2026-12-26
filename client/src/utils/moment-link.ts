import { url } from "./url-utils";
export { momentSummary } from "../../../shared/content-summary";

export function momentLink(id: number) {
	return url("/moments/" + id + "/");
}

// Browsers do not send the hash to the server. Recognise only our own legacy
// links, and never copy arbitrary query parameters into a shared address.
export function legacyMoment(hash: string) {
	const match = /^#(?:moment-([1-9]\d*)|discussion-moment:([1-9]\d*)(?:-comment-[1-9]\d*)?)$/.exec(hash);
	if (!match) return;
	const id = Number(match[1] || match[2]);
	if (Number.isSafeInteger(id)) return { id, fragment: match[2] ? hash : "" };
}

// A social crawler cannot use the viewer's short-lived media signature.
export function momentShareImage(src?: string) {
	return src && /^\/(?:images|assets\/images)\/[\w./-]+\.(?:png|webp|avif|jpe?g|gif)$/i.test(src)
		&& !src.includes("..") ? src : "/assets/images/demo-avatar.webp";
}
