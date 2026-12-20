import { registerAudio } from "./audio-embed";
import { parseVideoBlock, type Video } from "./video-directive";
import { registerFormulas } from "./markdown-formula";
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
registerFormulas(md);
registerAudio(md);

md.renderer.rules.fence = (tokens: any[], index: number) => {
	const { info, content } = tokens[index];
	const raw = info.trim().split(/\s+/, 1)[0].toLowerCase();
	const lang = /^[a-z0-9+#._-]{1,32}$/.test(raw) ? raw : "text";
	const code = md.utils.escapeHtml(content);
	if (lang === "mermaid" && content.length <= 30000 && !/^\s*(?:%%\{|---\s*$)/m.test(content)) {
		return '<figure class="markdown-mermaid" data-mermaid="" data-mermaid-state="pending">' +
			'<div class="markdown-mermaid__surface"><pre class="markdown-mermaid__fallback">' + code +
			'</pre><div class="markdown-mermaid__diagram"></div></div></figure>\n';
	}
	return '<pre><code data-shirine-code="' + lang + '" class="language-' + lang + '">' + code + '</code></pre>\n';
};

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

md.block.ruler.before("paragraph", "video_embed", (state: any, start: number, _end: number, silent: boolean) => {
	if (state.sCount[start] - state.blkIndent >= 4) return false;
	const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]);
	const video = parseVideoBlock(line);
	if (!video) return false;
	if (silent) return true;
	const token = state.push("video_embed", "", 0);
	token.map = [start, start + 1];
	token.meta = video;
	state.line = start + 1;
	return true;
}, { alt: ["paragraph"] });

md.renderer.rules.video_embed = (tokens: any[], index: number) => {
	const { provider, id, page } = tokens[index].meta as Video;
	const bilibili = provider === "bilibili";
	const src = bilibili
		? `https://player.bilibili.com/player.html?bvid=${id}&page=${page}&high_quality=1&danmaku=0&autoplay=0`
		: `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
	return `<div class="video-embed video-embed--${provider} my-4 aspect-video w-full rounded-2xl overflow-hidden shadow-lg bg-black/5"><iframe src="${src}" title="${bilibili ? "Bilibili" : "YouTube"} · ${id}" class="w-full h-full border-0" loading="lazy" allowfullscreen="true" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="encrypted-media; picture-in-picture"></iframe></div>\n`;
};

// The article table of contents and the rendered headings share IDs, including
// repeated names, inline formatting, Setext headings and non-Latin text.
function headingData(tokens: any[]) {
	const ids = new Set<string>();
	const suffixes = new Map<string, number>();
	const headings: Array<{ depth: number; slug: string; text: string }> = [];
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i].type !== "heading_open") continue;
		const text = (tokens[i + 1]?.children || [])
			.filter((t: any) => ["text", "code_inline", "image", "math_inline"].includes(t.type))
			.map((t: any) => t.content).join("").trim();
		const base = text.toLowerCase().replace(/\s+/g, "-").replace(/[^\p{L}\p{M}\p{N}_-]/gu, "") || "section";
		let slug = base;
		let n = suffixes.get(base) ?? 2;
		while (ids.has(slug)) slug = base + "-" + n++;
		suffixes.set(base, n);
		ids.add(slug);
		tokens[i].attrSet("id", slug);
		headings.push({ depth: Number(tokens[i].tag.slice(1)), slug, text });
	}
	return headings;
}

export function renderDynamicMarkdown(content: string): string {
	return renderDocument(content).html;
}

export function renderDocument(content: string) {
	const tokens = md.parse(content || "", {});
	const headings = headingData(tokens);
	const rendered = md.renderer.render(tokens, md.options, {});
	const html: string = sanitizeHtml(rendered, {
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
			"*": ["class", "id", "style", "title", "aria-*", "data-github-*"],
			code: ["data-shirine-code"],
			span: ["data-shirine-math"],
			div: ["data-shirine-math"],
			figure: ["data-mermaid", "data-mermaid-state"],
			img: ["src", "alt", "width", "height", "loading", "hidden", { name: "referrerpolicy", values: ["no-referrer"] }],
			iframe: [
				"src",
				"width",
				"height",
				"frameborder",
				"allowfullscreen",
				"loading",
				{ name: "referrerpolicy", values: ["strict-origin-when-cross-origin", "no-referrer"] },
				"allow",
				"scrolling",
				"sandbox",
				"title",
				"class",
				"style",
			],
			a: ["href", "name", "target", "rel"],
			video: ["src", "controls", "width", "height", "autoplay", "loop", "muted"],
			audio: ["src", "controls", "loop", "muted", { name: "preload", values: ["none", "metadata"] }],
			source: ["src", "type"],
		},
		allowedStyles: {
			"*": {
				"text-align": [/^(?:left|right|center|justify|start|end)$/],
				"vertical-align": [/^(?:top|middle|bottom|baseline)$/],
				"color": [/^#[a-f\d]{3,8}$/i, /^[A-Za-z]+$/, /^rgba?\([\d.,%\s]+\)$/i],
				"background-color": [/^#[a-f\d]{3,8}$/i, /^[A-Za-z]+$/, /^rgba?\([\d.,%\s]+\)$/i],
				"width": [/^\d{1,4}(?:\.\d{1,2})?(?:%|px|rem)$/],
				"max-width": [/^\d{1,4}(?:\.\d{1,2})?(?:%|px|rem)$/],
			},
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
	return { html, headings };
}
