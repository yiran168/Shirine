const REPOSITORY_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i;
const builtinAvatar = "/assets/images/demo-avatar.webp";

export function isGithubRepository(repo) {
	return typeof repo === "string" && REPOSITORY_PATTERN.test(repo) && !/\/\.{1,2}$/.test(repo);
}

// Static Markdown and database posts use the same markup. Nothing supplied by
// the author is interpolated until the entire owner/name pair is validated.
export function githubCardHtml(repo, variants = []) {
	if (!isGithubRepository(repo)) return "";
	const [owner, name] = repo.split("/");
	const avatar = variants.find(image => image.width === 64)?.src || builtinAvatar;
	const picture = owner.toLowerCase() === "yiran168"
		? `src="${avatar}" data-github-local-avatar`
		: "hidden";
	return `<a class="card-github fetch-waiting m3-state-layer not-prose" data-github-card data-github-repo="${repo}" href="https://github.com/${repo}" target="_blank" rel="noopener noreferrer">
	<div class="gc-titlebar">
		<div class="gc-titlebar-left">
			<span class="gc-owner"><img class="gc-avatar" alt="" width="24" height="24" loading="lazy" referrerpolicy="no-referrer" data-github-avatar ${picture}><span data-github-owner>${owner}</span></span>
			<span class="gc-divider" aria-hidden="true">/</span>
			<strong class="gc-repo">${name}</strong>
		</div>
		<span class="github-logo" aria-hidden="true"></span>
	</div>
	<p class="gc-description" data-github-description></p>
	<div class="gc-infobar" data-github-info>
		<span class="gc-stars" data-github-stars></span>
		<span class="gc-forks" data-github-forks></span>
		<span class="gc-license" data-github-license></span>
		<span class="gc-language" data-github-language></span>
	</div>
</a>`;
}
