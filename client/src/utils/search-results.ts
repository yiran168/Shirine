import { publicExcerpt } from "../../../shared/content-excerpt";
import type { PostListDto } from "../types/dto";
import { getPostUrlBySlug, url } from "./url-utils";

export function searchPage(query: string, page = 1) {
	const params = new URLSearchParams({ q: query });
	if (page > 1) params.set("page", String(page));
	return url("/search/") + "?" + params;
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
		excerpt: publicExcerpt(taxon || (useSummary ? summary : "") || post.searchExcerpt || summary || post.excerpt || "").slice(0, 210),
	};
}

// Highlight literal text only. Escape metacharacters, and keep normal framework escaping.
export function highlighted(text: string, query: string) {
	const term = query.trim();
	if (!term || term.length > 120) return [text];
	return text.split(new RegExp("(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "giu"));
}
