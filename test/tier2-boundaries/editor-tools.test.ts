import { expect, test } from "bun:test";
import { memberContent, publicSelection } from "../../shared/member-content";
import { changedLines, formatSelection } from "../../client/src/utils/editor-tools";
import { editorStats, equivalentMarkdown, looksLikeMarkdown } from "../../client/src/utils/editor-markdown";
import { editorDocument, stableEditorMedia, orderMedia } from "../../client/src/utils/media-library";
import { assistantTarget, buildRequest, parseTopic, plainTags, readAnswer, restoreLinks, safeContext, specialSyntax, tasks, type Task } from "../../client/src/utils/writing-assistant";
import { parseVideoBlock, videoDirective, videoFromInput } from "../../client/src/utils/video-directive";
import { renderDocument, renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";

test("formatting and outline respect code fences, nested markers and protected paragraphs", () => {
  const code = "````md\n## hidden\n```\n## also hidden\n````\n";
  const doc = "# 首页\n" + code + "~~~\n### code\n~~~\n## 正文 ##\n";
  const entries = editorStats(doc).headings;
  expect(entries.map(e => e.title)).toEqual(["首页", "正文"]);
  expect(doc.slice(entries[1].start)).toStartWith("## 正文");
  expect(formatSelection(code, 6, 15, "login")).toBeNull();
  const authOnly = formatSelection("top\n秘密\nbottom", 4, 6, "login")!;
  expect(memberContent(authOnly.content, false)).not.toContain("秘密");
  expect(memberContent(authOnly.content, true)).toContain("秘密");
  expect(formatSelection("a\nb", 0, 3, "numbered")?.content).toBe("1. a\n2. b");
  expect(formatSelection(code, 0, code.length, "code")?.content).toStartWith("\n`````\n");
  expect(formatSelection("", 0, 0, "formula")?.content).toContain("$$\nE = mc^2\n$$");
  expect(changedLines("a\nb\nc", "a\nnew\nmore\nc")).toEqual([{ left: 2, right: 2, removed: ["b"], added: ["new", "more"] }]);
  expect(editorStats("词".repeat(400) + " word").minutes).toBe(2);
  expect(editorStats("![photo](https://example.org/" + "a".repeat(5000) + ")")).toMatchObject({ chars: 0, minutes: 1 });
});

test("revision comparisons keep distant edits separate and preserve correct line numbers", () => {
  expect(changedLines("a\nb\nc\nd\ne", "😀\na\nb\n替换\n一行\nd")).toEqual([
    { left: 1, right: 1, removed: [], added: ["😀"] },
    { left: 3, right: 4, removed: ["c"], added: ["替换", "一行"] },
    { left: 5, right: 7, removed: ["e"], added: [] },
  ]);
  expect(changedLines("a\r\nb", "a\nb")).toEqual([]);
  expect(changedLines("a", "a")).toEqual([]);
  expect(changedLines("", "a")).toEqual([{ left: 1, right: 1, removed: [], added: ["a"] }]);
  const lines = Array.from({ length: 550 }, (_, index) => "line " + index);
  expect(changedLines("top\n" + lines.join("\n") + "\nend", "top\nend")).toEqual([
    { left: 2, right: 2, removed: lines, added: [] },
  ]);
});

test("editor stats follow the visible words, not media URLs or Markdown syntax", () => {
  expect(editorStats("**湖**\r\n===\r\n\r\n## [风](/url)\r\n\r\n## 风").headings).toEqual([
    { title: "湖", depth: 1, start: 0 },
    { title: "风", depth: 2, start: 11 },
    { title: "风", depth: 2, start: 25 },
  ]);
  expect(editorStats("# **日常** 😀\n\n[链接](/very/long/path?q=latin)\n\n![长图](/api/media/file/123)").chars).toBe(5);
  expect(editorStats("::: login\n**正文**\n:::\n\n::youtube[abcdefghijk]").chars).toBe(2);
  expect(editorStats("`x_y`\n\n```txt\n**字**\n```").chars).toBe(8);
});

test("member selections use the entire source, even for mixed blocks, duplicate text, CRLF, or unfinished sections", () => {
  for (const nl of ["\n", "\r\n"]) {
    const doc = ["Public", "::: login", "Public", "::: tip", "secret", ":::", "end", ":::", "after", "::: login", "last"].join(nl);
    const duplicate = doc.indexOf("Public", 1);
    expect(publicSelection(doc, 0, 6)).toBe("Public");
    expect(publicSelection(doc, duplicate, duplicate + 6)).toBeNull();
    expect(publicSelection(doc, 0, doc.indexOf("after") + 5)).toBeNull();
    expect(publicSelection(doc, doc.indexOf("after"), doc.indexOf("after") + 5)).toBe("after");
    expect(publicSelection(doc, doc.length - 3, doc.length)).toBeNull();
    const code = "~~~\n::: login\n~~~";
    expect(publicSelection(code, 4, 13)).toBe("::: login");
  }
});

test("Markdown round trips keep structure, tables, links and whitespace with semantic meaning", () => {
  expect(equivalentMarkdown("* One\n* Two\n", "- One\n- Two")).toBe(true);
  expect(equivalentMarkdown("## Title\n\n**body**", "## Title\n\n__body__")).toBe(true);
  for (const [a,b] of [
    ["a ![cat](/img) b", "a\n\n![cat](/img)\n\nb"],
    ["[Link](/original)", "[Link](/other)"],
    ["x  \ny", "x\ny"], ["## Title", "### Title"],
    ["1. One\n\n2. Two", "1. One\n2. Two"],
    ["~~~js\nx\n~~~", "~~~ts\nx\n~~~"],
  ]) expect(equivalentMarkdown(a, b)).toBe(false);
  for (const raw of ["::: login\nx\n:::", "::youtube[5gIf0_xpFPI]", "- [ ] Todo", "<span>x</span>", "$x$", "---\ntitle: Hello\n---"]) {
    expect(specialSyntax(raw)).toBe(true);
  }
  expect(looksLikeMarkdown("## Heading\n\n**strong**")).toBe(true);
  expect(looksLikeMarkdown("/usr/local")).toBe(false);
});

test("new and legacy embeds accept only supported targets, keep page numbers, and leave code untouched", () => {
  const b = videoFromInput("https://www.bilibili.com/video/BV1fK4y1s7Qf?p=3&ref=private")!;
  expect(videoDirective(b)).toBe('::bilibili{bvid="BV1fK4y1s7Qf" p=3}');
  expect(parseVideoBlock(videoDirective(b))).toEqual(b);
  for (const url of ["5gIf0_xpFPI", "https://youtu.be/5gIf0_xpFPI?t=34", "https://youtube.com/watch?v=5gIf0_xpFPI", "https://m.youtube.com/shorts/5gIf0_xpFPI"]) {
    expect(videoDirective(videoFromInput(url)!)).toBe("::youtube[5gIf0_xpFPI]");
  }
  for (const url of ["https://youtube.com.invalid/watch?v=5gIf0_xpFPI", "https://me@www.youtube.com/watch?v=5gIf0_xpFPI", "https://bilibili.com/video/BV1fK4y1s7Qf?p=no", "not-a-video-id", "javascript:alert(1)"]) {
    expect(videoFromInput(url)).toBeNull();
  }
  const html = renderDynamicMarkdown('::bilibili{bvid="BV1fK4y1s7Qf" title="video" p=3}\n::youtube{id="5gIf0_xpFPI" preload="auto"}');
  expect(html.match(/<iframe/g)).toHaveLength(2);
  expect(html).toContain("page=3");
  expect(html).toContain("youtube-nocookie.com/embed/5gIf0_xpFPI");
  expect(html).toContain('loading="lazy"');
  for (const example of ["`::youtube[5gIf0_xpFPI]`", "~~~\n::youtube[5gIf0_xpFPI]\n~~~", "    ::youtube[5gIf0_xpFPI]", "text ::youtube[5gIf0_xpFPI]", "::youtube[broken]"]) {
    expect(renderDynamicMarkdown(example)).not.toContain("<iframe");
  }
});

test("the preview, article and table of contents use the same headings and inert math placeholders", () => {
  const { headings, html } = renderDocument("## **旅行**\n\n## 旅行\n\n## 旅行-2\n\n한국어\n===\n\n~~~\n## code\n~~~\n\n$x < 4$ and $y$.\n\n$$\nE = mc^2\n$$");
  expect(headings.map(h => h.slug)).toEqual(["旅行","旅行-2","旅行-2-2","한국어"]);
  for (const h of headings) expect(html).toContain('id="' + h.slug + '"');
  expect(html.match(/data-shirine-math="inline"/g)).toHaveLength(2);
  expect(html).toContain("x &lt; 4");
  expect(html).toContain('data-shirine-math="block"');
  expect(renderDynamicMarkdown("`$x$`\n\n~~~\n$$y$$\n~~~\n\n$30 per day, $40 total")).not.toContain("data-shirine-math");
  const safe = renderDynamicMarkdown('<div style="position:fixed;background-image:url(https://outside.example/);color:#333;text-align:center" onclick="x()" data-swup="true">x</div>');
  expect(safe).toContain("text-align:center");
  expect(safe).not.toMatch(/position|outside\.example|onclick|data-swup/);
});

test("working copies, history and Markdown exports discard only local presentation signatures", () => {
  const base = "/api/blob/gallery/%E5%A4%9C.webp";
  const signed = base + "?expires=555&signature=" + "c".repeat(64);
  const text = "![A](" + signed + ") <img src='" + signed.replace("&","&amp;") + "'> https://external.example" + signed;
  const doc = editorDocument({ content: text, description: "![cover](" + signed + ")", image: signed, photos: [signed], title: "title" });
  expect(doc.content).toBe("![A](" + base + ") <img src='" + base + "'> https://external.example" + signed);
  expect(doc.image).toBe(base);
  expect(doc.description).toBe("![cover](" + base + ")");
  expect(doc.photos).toEqual([base]);
  expect(stableEditorMedia(base + "?width=120")).toBe(base + "?width=120");
  const files = [
    { key: "z", uploaded: "2025-01-01", size: 1, url: "/z" },
    { key: "a", uploaded: "2026-01-01", size: 2, url: "/a" },
  ];
  expect(orderMedia(files, "recent")[0].key).toBe("a");
  expect(orderMedia(files, "largest")[0].key).toBe("a");
  expect(files[0].key).toBe("z");
});

test("AI requests exclude member blocks, common credentials and links and never restore reordered or nested URLs", () => {
  const text = 'Start\n::: login\nPRIVATE\n:::\n![A](/api/blob/local.webp)\n[Link](https://outside.example/url)\n"api_key": "HIDDEN"\nBearer HIDDEN';
  const clean = safeContext(text);
  expect(clean.hidden).toBe(true);
  expect(clean.refs).toHaveLength(2);
  const request = buildRequest("polish", "post", "Do it sk-abcdefghijk", text, "en");
  expect(request.prompt).not.toMatch(/PRIVATE|HIDDEN|outside|local\.webp|abcdefghijk/);
  expect(restoreLinks("![A](⟦URL1⟧) [Link](⟦URL2⟧)", clean.refs)).toBe("![A](/api/blob/local.webp) [Link](https://outside.example/url)");
  for (const answer of ["⟦URL2⟧ ⟦URL1⟧", "[x](⟦URL1⟧)", "<a title='[x](⟦URL1⟧)'> <img src='⟦URL2⟧'>", "https://example.com/?u=⟦URL1⟧&b=⟦URL2⟧"]) {
    expect(restoreLinks(answer, clean.refs)).toBe(answer);
  }
  expect(restoreLinks("⟦URL1⟧",["data:image/png;base64,QUJD"])).toBe("⟦URL1⟧");
  expect(parseTopic('```json\n{"title":" Test ","summary":"hello","tags":["A","A"," #B"],"content":"Body"}\n```')).toEqual({ title: "Test", description: "hello", tags: "A, B", content: "Body" });
  expect(parseTopic('{"content":null}')).toBeNull();
});

test("AI actions target the editor's actual fields and keep tags and reviews out of the body", () => {
  for (const surface of ["post", "moment", "page"] as const) {
    expect(assistantTarget(surface, "tags")).toBe(surface === "page" ? null : "tags");
    for (const field of ["title", "summary"] as const)
      expect(assistantTarget(surface, field)).toBe(surface === "post" ? field : null);
    expect(assistantTarget(surface, "reply")).toBeNull();
    expect(assistantTarget(surface, "review")).toBe("copy");
    expect(assistantTarget(surface, "generate")).toBe("body");
  }
  for (const task of Object.keys(tasks) as Task[])
    expect(assistantTarget("comment", task)).toBe(task === "reply" ? "reply" : null);
});

test("AI tags accept structured or legacy replies without splitting names or inserting broken JSON", () => {
  for (const value of [
    "#雨后, 城市、骑行，城市", "雨后 城市 骑行", "#雨后 ＃城市 #骑行", "雨后；城市;骑行",
    '["雨后","城市","骑行",42]', '```json\n{"tags":["雨后","城市","骑行"]}\n```',
  ]) expect(plainTags(value)).toBe("雨后, 城市, 骑行");
  expect(plainTags('["GitHub Actions","C#","github actions","Cloudflare Pages"]')).toBe("GitHub Actions, C#, Cloudflare Pages");
  expect(plainTags("Machine Learning, New York City")).toBe("Machine Learning, New York City");
  expect(plainTags('["雨后","城市"')).toBe("");
  expect(plainTags("https://example.test, #读书")).toBe("读书");
  expect(parseTopic('{"content":"Body","tags":["一 二 三","C#"]}')?.tags).toBe("一 二 三, C#");
});

test("split UTF-8 provider output preserves visible content, flags interruptions and ignores text after completion", async () => {
  for (const finish of ["stop", "length", "content_filter", "missing", "done"]) {
    const token = JSON.stringify({ choices: [{ delta: { content: "文字🌸", reasoning: "ignore" } }] });
    const tail = finish === "missing" ? "" : finish === "done" ? "data: [DONE]" : "data: " + JSON.stringify({ choices: [{ finish_reason: finish }] });
    const packet = new TextEncoder().encode("data: " + token + "\r\n\r\n" + tail + (tail ? "\n\ndata: " + token + "\n\n" : ""));
    const stream = new ReadableStream({ start(c) { for (const byte of packet) c.enqueue(new Uint8Array([byte])); c.close(); } });
    let output = "";
    const incomplete = await readAnswer(new Response(stream, { headers: { "Content-Type": "text/event-stream" } }), answer => output = answer, "failed");
    expect(output).toBe("文字🌸");
    expect(incomplete).toBe(!["stop","done"].includes(finish));
  }
});
