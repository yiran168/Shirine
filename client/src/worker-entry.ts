import { handle } from "@astrojs/cloudflare/handler";
import { createApp } from "astro/app/entrypoint";

// The site renders many small Astro components. Encoding the finished HTML
// once avoids thousands of individual stream writes in the Pages runtime.
// The standard Cloudflare handler still forwards assets and API Responses
// (including media streams), cookies, environment bindings and waitUntil.
const app = createApp({ streaming: false });
type Args = Parameters<typeof handle>;

const worker = {
	fetch(request: Args[2], env: Args[3], context: Args[4]) {
		return handle(app.manifest, app, request, env, context);
	},
};

export default worker;

// The pinned Pages adapter also consumes Astro's factory-based entry point.
export function createExports() {
	return { default: worker };
}
