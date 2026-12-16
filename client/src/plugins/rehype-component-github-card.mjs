import { fromHtml } from "hast-util-from-html";
import { githubCardHtml } from "../utils/github-card.mjs";

export function GithubCardComponent(properties, children, images = []) {
	if (Array.isArray(children) && children.length !== 0) return null;
	const html = githubCardHtml(properties.repo, images);
	if (!html) return null;
	return fromHtml(html, { fragment: true }).children[0];
}
