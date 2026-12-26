import { publicExcerpt } from "../../../shared/content-excerpt";
import type { PostListDto } from "../types/dto";
import { getPostUrlBySlug, url } from "./url-utils";

export type SearchOptions = {
	category?: string;
	tag?: string;
	sort?: "newest" | "oldest";
	lang?: string;
};

export function searchOptions(params: URLSearchParams): SearchOptions {
	const label = (key: string) => {
		const value = params.get(key);
		return value && value.length <= 200 && !/\/\/|\/api\/|data:|[\u0000-\u001f]/i.test(value) ? value : undefined;
	};
	const sort = params.get("sort");
	return { category:label("category"), tag:label("tag"),
		sort:sort === "newest" || sort === "oldest" ? sort : undefined };
}

export function searchPage(query: string, page = 1, options: SearchOptions = {}) {
	const params = new URLSearchParams({ q: query });
	for (const key of ["category","tag","sort","lang"] as const) {
		if (options[key]) params.set(key,options[key]);
	}
	if (page > 1) params.set("page", String(page));
	return url("/search/") + "?" + params;
}

function snippet(source:string, term:string) {
	const text = publicExcerpt(source);
	if (text.length <= 210) return text;
	const hit = text.toLowerCase().indexOf(term);
	let start = Math.min(text.length-210, Math.max(0,hit-44));
	if (/[\uDC00-\uDFFF]/.test(text[start])) start--;
	let end = start+210;
	if (/[\uD800-\uDBFF]/.test(text[end-1])) end--;
	return (start > 0 ? "…" : "") + text.slice(start,end) + (end < text.length ? "…" : "");
}

export function searchItem(post: PostListDto, query: string) {
	const term = query.toLowerCase();
	const taxon = [post.category, ...(post.tags || [])]
		.filter(label => label && label.toLowerCase().includes(term)).join(" · ");
	const summary = publicExcerpt(post.description || "");
	const useSummary = summary.toLowerCase().includes(term);
	return {
		url: getPostUrlBySlug(String(post.slug || post.id)),
		title: post.title,
		excerpt: snippet(taxon || (useSummary ? summary : "") || post.searchExcerpt || summary || post.excerpt || "", term),
	};
}

// Highlight literal text only. Escape metacharacters, and keep normal framework escaping.
export function highlighted(text: string, query: string) {
	const term = query.trim();
	if (!term || term.length > 120) return [text];
	return text.split(new RegExp("(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "giu"));
}
