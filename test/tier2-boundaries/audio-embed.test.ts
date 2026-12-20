import { expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { audioLabel, audioMarkdown, audioSource, parseAudioLine } from "../../client/src/utils/audio-embed";
import { renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";
import { editorStats, equivalentMarkdown } from "../../client/src/utils/editor-markdown";
import { editorMediaPath, stableEditorMedia } from "../../client/src/utils/media-library";
import { createImageRenewal } from "../../client/src/utils/media-refresh";

const clip = { title: "夏日 & bells", src: "/assets/audio/Baka.wav" };

test("audio block round-trips between source, visual editor, preview and article", () => {
  const line = audioMarkdown(clip);
  expect(parseAudioLine(line)).toEqual(clip);
  const html = renderDynamicMarkdown("hello\n" + line + "\n\nworld");
  expect(html).toContain('<figure class="shirine-audio">');
  expect(html).toContain("<figcaption>夏日 &amp; bells</figcaption>");
  expect(html).toContain('src="/assets/audio/Baka.wav"');
  expect(html).toContain('preload="none"');
  expect(html).toContain("controls");
  expect(html).not.toContain("autoplay");
  expect(editorStats(line).chars).toBe(editorStats(clip.title).chars);
  expect(equivalentMarkdown(line, line + "\n")).toBe(true);
  expect(equivalentMarkdown(line, line.replace("Baka", "Ciallo"))).toBe(false);
  for (const source of ["    " + line, "~~~\n" + line + "\n~~~", "Example " + line, "inline " + String.fromCharCode(96) + line + String.fromCharCode(96)]) {
    expect(renderDynamicMarkdown(source)).not.toContain("<audio");
  }
});

test("only stable media paths or HTTPS are accepted, and labels cannot escape into markup", () => {
  expect(audioLabel('a[one]\n$"\\<test>.wav')).toBe("a one test");
  expect(audioLabel("录音.m4a")).toBe("录音");
  for (const src of ["javascript:x", "//elsewhere/test.mp3", "data:audio/ogg,a", "https://user:pass@example.com/a.wav",
    "/assets/../api/admin/users", "/api/blob/../../me", "https:///example.com/a", '/assets/a" autoplay="true', "/assets/audio\\bad.mp3"]) {
    expect(audioSource(src)).toBe("");
    expect(audioMarkdown({ ...clip, src })).toBe("");
  }
  const literal = ':audio-reader[<b>demo</b>]{src="https://example.org/sound.mp3?x=1&y=2"}';
  const html = renderDynamicMarkdown(literal);
  expect(html).toContain("&lt;b&gt;demo&lt;/b&gt;");
  expect(html).toContain("x=1&amp;y=2");
  expect(html).not.toContain("<b>");
});

test("audio upload, media references and byte range playback follow post publication and login gates", async () => {
  const env = new TestEnvironment();
  try {
    const admin = await env.createSuperadmin();
    const user = await env.createUser("reader", "Test-reader-12");
    const file = Bun.file(new URL("../../client/public/assets/audio/Baka.wav", import.meta.url));
    const form = new FormData();
    form.set("file", new File([await file.arrayBuffer()], "测试录音.wav", { type: "audio/wav" }));
    const headers = { Cookie: admin.cookie };
    const { data, status } = await env.requestJson("/api/upload", { method: "POST", headers, body: form });
    expect(status).toBe(200);
    const src = editorMediaPath(data.url);
    expect(src).toStartWith("/api/blob/audio/");
    const line = audioMarkdown({ src, title: "测试录音" });
    expect((await env.request(src)).status).toBe(403);
    const content = "Intro\n\n::: login\n" + line + "\n:::";
    expect((await env.requestJson("/api/posts", { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Recording", slug: "recording", content }) })).status).toBe(201);
    const refs = await env.requestJson("/api/upload/references?key=" + encodeURIComponent(data.key), { headers });
    expect(refs.data.report.examples.map((x: {kind: string}) => x.kind)).toContain("post");
    const guest = await env.requestJson("/api/posts/recording");
    expect(guest.data.post.content).not.toContain(src);
    const member = await env.requestJson("/api/posts/recording", { headers: { Cookie: user.cookie } });
    const signed = String(member.data.post.content).match(/src="([^"]+)"/)?.[1];
    expect(signed).toContain("signature=");
    expect(stableEditorMedia(member.data.post.content)).toContain(line);
    expect(renderDynamicMarkdown(member.data.post.content)).toContain("&amp;signature=");
    expect((await env.request(signed!, { headers: { Range: "bytes=0-15" } })).status).toBe(401);
    const stream = await env.request(signed!, { headers: { Cookie: user.cookie, Range: "bytes=0-15" } });
    expect(stream.status).toBe(206);
    expect(stream.headers.get("Content-Range")).toBe("bytes 0-15/" + file.size);
    expect((await stream.arrayBuffer()).byteLength).toBe(16);
  } finally { env.close(); }
});

test("renew an expired clip at the previous playback offset without starting paused media", async () => {
  const origin = "https://example.org";
  const path = "/api/blob/audio/demo.mp3?expires=10&signature=" + "a".repeat(64);
  const next = path.replace("expires=10", "expires=200");
  let plays = 0;
  const media = Object.assign(new EventTarget(), { currentSrc: "", src: origin + path, currentTime: 2,
    paused: true, isConnected: true, play: async () => { plays++; } }) as unknown as HTMLAudioElement;
  const renew = createImageRenewal(origin, (async () => Response.json({ success: true, url: next })) as typeof fetch);
  await renew(media, new Event("error"));
  expect(media.src).toBe(next);
  expect(media.currentTime).toBe(2);
  expect(plays).toBe(0);
});
