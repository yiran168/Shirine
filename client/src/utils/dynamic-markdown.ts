import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { githubCardHtml, isGithubRepository } from "./github-card.mjs";

declare const __SHIRINE_OWNER_IMAGES__: { width: number; src: string }[];
const ownerImages = typeof __SHIRINE_OWNER_IMAGES__ === "undefined" ? [] : __SHIRINE_OWNER_IMAGES__;

const md = new MarkdownIt({
	html: true,
	linkify: true,
	typographer: true,
});

// Recognize a complete directive block only. Code fences and inline examples
// are handled by Markdown itself and must never cause a request to GitHub.
md.block.ruler.before("paragraph", "github_card", (state: any, start: number, _end: number, silent: boolean) => {
	if (state.sCount[start] - state.blkIndent >= 4) return false;
	const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]);
	const repo = /^::github\{\s*repo\s*=\s*(["'])([^"']+)\1\s*\}\s*$/.exec(line)?.[2];
	if (!isGithubRepository(repo)) return false;
	if (silent) return true;
	const token = state.push("github_card", "", 0);
	token.map = [start, start + 1];
	token.meta = repo;
	state.line = start + 1;
	return true;
}, { alt: ["paragraph"] });
md.renderer.rules.github_card = (tokens: any[], index: number) => githubCardHtml(tokens[index].meta, ownerImages) + "\n";

md.renderer.rules.heading_open = (tokens: any[], idx: number, options: any, _env: any, self: any) => {
	const nextToken = tokens[idx + 1];
	let headingText = "";
	if (nextToken && nextToken.children) {
		headingText = nextToken.children
			.filter((t: any) => t.type === "text" || t.type === "code_inline")
			.map((t: any) => t.content)
			.join("");
	} else if (nextToken && nextToken.content) {
		headingText = nextToken.content;
	}
	const slug = headingText
		.trim()
		.toLowerCase()
		.replace(/[\s\t\n]+/g, "-")
		.replace(/[^\w\u4e00-\u9fa5\-_]/g, "");
	if (slug) {
		tokens[idx].attrSet("id", slug);
	}
	return self.renderToken(tokens, idx, options);
};

export function extractHeadings(content: string): Array<{ depth: number; slug: string; text: string }> {
	if (!content) return [];
	const headings: Array<{ depth: number; slug: string; text: string }> = [];
	const lines = content.split(/\r?\n/);
	let inCodeBlock = false;
	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed.startsWith("```")) {
			inCodeBlock = !inCodeBlock;
			continue;
		}
		if (inCodeBlock) continue;
		const match = trimmed.match(/^(#{1,6})\s+(.+)$/);
		if (match) {
			const depth = match[1].length;
			const text = match[2].trim().replace(/[*_`~]/g, "");
			const slug = text
				.toLowerCase()
				.replace(/[\s\t\n]+/g, "-")
				.replace(/[^\w\u4e00-\u9fa5\-_]/g, "");
			headings.push({ depth, slug, text });
		}
	}
	return headings;
}

export function preprocessVideoDirectives(content: string): string {
	if (!content) return "";

	// 1. Bilibili directive: ::bilibili{bvid="..." p=1} or ::bilibili[BVxxx]
	let processed = content.replace(
		/::bilibili(?:\{([^}]*)\}|\[([a-zA-Z0-9_-]+)\])/g,
		(_, attrs, bvidDirect) => {
			let bvid = bvidDirect || "";
			let page = 1;
			if (attrs) {
				const bvidMatch = attrs.match(/bvid=["']?([a-zA-Z0-9_-]+)["']?/);
				if (bvidMatch) bvid = bvidMatch[1];
				const pageMatch = attrs.match(/p(?:age)?=["']?(\d+)["']?/);
				if (pageMatch) page = parseInt(pageMatch[1], 10);
			}
			if (!bvid) return "";
			return `<div class="video-embed video-embed--bilibili my-4 aspect-video w-full rounded-2xl overflow-hidden shadow-lg border border-[var(--outline-variant)]/20 bg-black/5"><iframe src="https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&page=${page}&high_quality=1&danmaku=0" class="w-full h-full border-0" allowfullscreen="true" scrolling="no" frameborder="0" sandbox="allow-top-navigation allow-same-origin allow-forms allow-scripts"></iframe></div>`;
		}
	);

	// 2. YouTube directive: ::youtube{id="..."} or ::youtube[id]
	processed = processed.replace(
		/::youtube(?:\{([^}]*)\}|\[([a-zA-Z0-9_-]+)\])/g,
		(_, attrs, idDirect) => {
			let id = idDirect || "";
			if (attrs) {
				const idMatch = attrs.match(/id=["']?([a-zA-Z0-9_-]+)["']?/);
				if (idMatch) id = idMatch[1];
			}
			if (!id) return "";
			return `<div class="video-embed video-embed--youtube my-4 aspect-video w-full rounded-2xl overflow-hidden shadow-lg border border-[var(--outline-variant)]/20 bg-black/5"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1" class="w-full h-full border-0" allowfullscreen="true" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"></iframe></div>`;
		}
	);

	return processed;
}

export function renderDynamicMarkdown(content: string): string {
	if (!content) return "";
	const preprocessed = preprocessVideoDirectives(content);
	const rendered = md.render(preprocessed);
	return sanitizeHtml(rendered, {
		allowedTags: sanitizeHtml.defaults.allowedTags.concat([
			"img",
			"iframe",
			"details",
			"summary",
			"code",
			"pre",
			"span",
			"div",
			"kbd",
			"samp",
			"sub",
			"sup",
			"mark",
			"video",
			"audio",
			"source",
			"table",
			"thead",
			"tbody",
			"tr",
			"th",
			"td",
		]),
		allowedAttributes: {
			...sanitizeHtml.defaults.allowedAttributes,
			"*": ["class", "id", "style", "title", "aria-*", "data-*"],
			img: ["src", "alt", "width", "height", "loading", "hidden", { name: "referrerpolicy", values: ["no-referrer"] }],
			iframe: [
				"src",
				"width",
				"height",
				"frameborder",
				"allowfullscreen",
				"allow",
				"scrolling",
				"sandbox",
				"title",
				"class",
				"style",
			],
			a: ["href", "name", "target", "rel"],
			video: ["src", "controls", "width", "height", "autoplay", "loop", "muted"],
			audio: ["src", "controls", "autoplay", "loop", "muted"],
			source: ["src", "type"],
		},
		allowedIframeHostnames: [
			"player.bilibili.com",
			"www.bilibili.com",
			"bilibili.com",
			"www.youtube.com",
			"youtube.com",
			"www.youtube-nocookie.com",
		],
	});
}
