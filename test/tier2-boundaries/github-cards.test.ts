import { expect, test } from "bun:test";
import { GithubCardComponent } from "../../client/src/plugins/rehype-component-github-card.mjs";
import { githubCardHtml, isGithubRepository } from "../../client/src/utils/github-card.mjs";
import { renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";
import { dynamicMarkdownSyntaxes } from "../../client/src/utils/markdown-assets";

test("posts, pages and unlocked Markdown render linked owner cards with the local picture", () => {
  const html = renderDynamicMarkdown('正文\n::github{repo="Yiran168/Shirine"}\n\n结尾');
  expect(html).toContain('href="https://github.com/Yiran168/Shirine"');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).toContain("data-github-local-avatar");
  expect(html).toContain('src="/assets/images/demo-avatar.webp"');
  expect(html).toContain('referrerpolicy="no-referrer"');
  expect(html).toContain("结尾");
  expect(dynamicMarkdownSyntaxes(html).syntaxes).toEqual(["github-card"]);
  const thumbnail = "/assets/images/owner/abcdef-64.webp";
  const card = GithubCardComponent({ repo: "yiran168/Shirine" }, [], [{ width: 64, src: thumbnail }]);
  expect(card?.tagName).toBe("a");
  expect(JSON.stringify(card)).toContain(thumbnail);
  expect(GithubCardComponent({ repo: "owner/repo" }, ["unexpected"])).toBeNull();
});

test("other GitHub authors keep their own avatar and examples remain literal", () => {
  const html = renderDynamicMarkdown("::github{repo='withastro/astro'}");
  expect(html).toContain("data-github-avatar");
  expect(html).not.toContain("data-github-local-avatar");
  expect(html).not.toContain("demo-avatar");
  const sample = '::github{repo="yiran168/Shirine"}';
  for (const source of ["`" + sample + "`", "~~~markdown\n" + sample + "\n~~~", "    " + sample, "正文 " + sample]) {
    const literal = renderDynamicMarkdown(source);
    expect(literal).not.toContain("data-github-card");
    expect(literal).toContain("::github");
    expect(dynamicMarkdownSyntaxes(literal).syntaxes).toEqual([]);
  }
});

test("only complete repository names can produce a card or an API request", () => {
  for (const value of ["../repo", "owner/.", "owner/..", "a/b/c", "example", "a/b?x", 'a/b" extra="x', "a/b#c", null]) {
    expect(isGithubRepository(value)).toBe(false);
    expect(githubCardHtml(value)).toBe("");
    expect(GithubCardComponent({ repo: value }, [])).toBeNull();
  }
  expect(isGithubRepository("owner-1/.github")).toBe(true);
});
