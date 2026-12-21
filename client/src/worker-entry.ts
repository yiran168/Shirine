import { handle } from "@astrojs/cloudflare/handler";
import { createApp } from "astro/app/entrypoint";
import { servePresetAudio } from "./utils/preset-audio";

const audioFiles = new Map(__SHIRINE_PRESET_MEDIA__
	.filter(file => /\.(?:mp3|wav)$/.test(file.url))
	.map(file => [file.url, file]));

// The site renders many small Astro components. Encoding the finished HTML
// once avoids thousands of individual stream writes in the Pages runtime.
// The standard Cloudflare handler still forwards assets and API Responses
// (including media streams), cookies, environment bindings and waitUntil.
const app = createApp({ streaming: false });
type Args = Parameters<typeof handle>;

const worker = {
	fetch(request: Args[2], env: Args[3], context: Args[4]) {
		const file = audioFiles.get(new URL(request.url).pathname);
		if (file) return servePresetAudio(request, env.ASSETS, file);
		return handle(app.manifest, app, request, env, context);
	},
};

export default worker;

// The pinned Pages adapter also consumes Astro's factory-based entry point.
export function createExports() {
	return { default: worker };
}
