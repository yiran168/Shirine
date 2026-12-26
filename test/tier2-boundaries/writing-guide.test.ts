import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { legacyIndex } from "../../client/src/components/admin/legacy-guide-index";
import { SUPPORTED_LANGUAGES, getAdminText, loadAdminText } from "../../client/src/i18n/adminI18n";
import { renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";
import { writingExamples } from "../../client/src/utils/writing-guide";
import { memberContent } from "../../shared/member-content";

for (const { code } of SUPPORTED_LANGUAGES) {
  test(`writing examples match the post renderer in ${code}`, async () => {
    await loadAdminText(code);
    const examples = writingExamples(code);
    const labels = getAdminText(code);
    const docs = new Map(examples.map(item => [item.id, renderDynamicMarkdown(memberContent(item.source, true))]));
    expect(docs.size).toBe(examples.length);
    expect(examples.every(item => item.label.trim() && item.source.trim())).toBe(true);
    expect(docs.get("guide-basic")).toContain("<h2");
    expect(docs.get("guide-table")).toContain("<table>");
    expect(docs.get("guide-kbd")).toContain("<kbd>Ctrl</kbd>");
    expect(docs.get("guide-details")).toContain("<summary>");
    expect(docs.get("guide-image")).toContain('src="/logo/icon.webp"');
    expect(docs.get("guide-code")).toContain('data-shirine-code="ts"');
    expect(docs.get("guide-formula")).toContain('data-shirine-math="block"');
    expect(docs.get("guide-mermaid")).toContain("data-mermaid-state");
    expect(docs.get("guide-github")).toContain('data-github-repo="yiran168/Shirine"');
    expect(docs.get("guide-video")).toContain('src="https://player.bilibili.com/');
    expect(docs.get("guide-video")).toContain('src="https://www.youtube-nocookie.com/');
    const restricted = examples.find(item => item.id === "guide-member")!;
    const guest = renderDynamicMarkdown(memberContent(restricted.source, false, false));
    expect(guest).toContain(labels.syntax.public);
    expect(guest).not.toContain(labels.writing.member);
    expect(docs.get("guide-member")).toContain(labels.writing.member);
    expect(docs.get("guide-member")).not.toContain("::: login");
  });
}

test("the legacy template index addresses every original example exactly once", () => {
  const source = readFileSync(new URL("../../client/src/components/admin/LegacyWritingGuide.svelte", import.meta.url), "utf8");
  const sections = Array.from(source.matchAll(/id="(legacy-[\w-]+)"/g), m => m[1]);
  expect(legacyIndex.map(item => item.id)).toEqual(sections);
  expect(new Set(sections).size).toBe(28);
  expect(source.match(/=> copyToClipboard\(/g)?.length).toBe(sections.length);
});
