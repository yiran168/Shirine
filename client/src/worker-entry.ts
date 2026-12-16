import { handle } from "@astrojs/cloudflare/handler";
import { App } from "astro/app";
import type { SSRManifest } from "astro";

// The site renders many small Astro components. Encoding the finished HTML
// once avoids thousands of individual stream writes in the Pages runtime.
// The standard Cloudflare handler still forwards assets and API Responses
// (including media streams), cookies, environment bindings and waitUntil.
export function createExports(manifest: SSRManifest) {
	const app = new App(manifest, false);
	type Args = Parameters<typeof handle>;
	return {
		default: {
			fetch(request: Args[2], env: Args[3], context: Args[4]) {
				return handle(manifest, app, request, env, context);
			},
		},
	};
}
