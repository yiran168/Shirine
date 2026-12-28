import { expect, test } from "bun:test";
import { audioDuration, createTrackEditor, type TrackFields } from "../../client/src/utils/music/track-editor";
import { loadAdminText } from "../../client/src/i18n/adminI18n";

function fixture() {
  const track: TrackFields = { source: "/original.wav", duration: 35, cover: "/cover.png" };
  const reports: (number | null)[] = [];
  const pending: { input: File | string; signal: AbortSignal; resolve: (seconds: number | null) => void }[] = [];
  const editor = createTrackEditor(seconds => reports.push(seconds), (input, signal) =>
    new Promise(resolve => pending.push({ input, signal, resolve })));
  return { track, reports, pending, editor };
}

const wav = new File([], "sample.wav", { type: "audio/wav" });

test("uncompressed WAV duration skips padded metadata and reads only the header of a larger file", async () => {
  const header = new Uint8Array(54);
  const view = new DataView(header.buffer);
  const tag = (pos: number, name: string) => header.set(new TextEncoder().encode(name), pos);
  const u32 = (pos: number, value: number) => view.setUint32(pos, value, true);
  const u16 = (pos: number, value: number) => view.setUint16(pos, value, true);
  const silence = new Uint8Array(3 * 32000);
  tag(0, "RIFF"); u32(4, header.length - 8 + silence.length); tag(8, "WAVE");
  tag(12, "JUNK"); u32(16, 1);
  tag(22, "fmt "); u32(26, 16); u16(30, 1); u16(32, 1);
  u32(34, 16000); u32(38, 32000); u16(42, 2); u16(44, 16);
  tag(46, "data"); u32(50, silence.length);
  const sample = new File([header, silence], "silence.wav");
  const controller = new AbortController();
  expect(await audioDuration(sample, controller.signal)).toBe(3);
  const canceled = audioDuration(sample, controller.signal);
  controller.abort();
  expect(await canceled).toBeNull();
});

test("FLAC duration uses the sample count rather than the compressed size", async () => {
  const bytes = new Uint8Array(45);
  bytes.set(new TextEncoder().encode("fLaC"));
  const view = new DataView(bytes.buffer);
  view.setUint32(4, 0x80000022);
  view.setUint32(18, 44100 << 12);
  view.setUint32(22, 44100 * 241);
  const file = new File([bytes], "metadata.flac");
  expect(await audioDuration(file, new AbortController().signal)).toBe(241);
});

test("a failed audio upload never starts a duration read or changes the previous track", async () => {
  const { track, pending, editor } = fixture();
  const before = { ...track };
  await editor.upload(track, "source", wav, async () => {});
  expect(track).toEqual(before);
  expect(pending).toHaveLength(0);
});

test("late metadata cannot override a new source or a manual edit, even for identical URLs", async () => {
  const { track, reports, pending, editor } = fixture();
  const old = editor.probe(track);
  track.source = "/latest.wav";
  const next = editor.probe(track);
  expect(pending[0].signal.aborted).toBe(true);
  pending[1].resolve(20);
  await next;
  pending[0].resolve(11);
  await old;
  expect(track.duration).toBe(20);
  const again = editor.probe(track);
  editor.edit(track, "duration");
  track.duration = 48;
  pending[2].resolve(5);
  await again;
  expect(track.duration).toBe(48);
  expect(reports).toEqual([20]);
});

test("the latest upload wins per row and field, and metadata uses only its successful file", async () => {
  const { track, pending, editor } = fixture();
  const deferred = Promise.withResolvers<string>();
  const old = editor.upload(track, "source", wav, async accept => accept(await deferred.promise));
  const newer = new File([], "new.wav", { type: "audio/wav" });
  await editor.upload(track, "source", newer, async accept => accept("/new.wav"));
  await editor.upload(track, "cover", new File([], "new.png"), async accept => accept("/new.png"));
  expect(track.duration).toBeUndefined();
  expect(pending).toHaveLength(1);
  expect(pending[0].input).toBe(newer);
  pending[0].resolve(28);
  deferred.resolve("/stale.wav");
  await old;
  expect(track).toEqual({ source: "/new.wav", duration: 28, cover: "/new.png" });
});

test("manual source, duration and cover edits survive uploads that finish after typing", async () => {
  const { track, pending, editor } = fixture();
  for (const field of ["source", "cover"] as const) {
    await editor.upload(track, field, wav, async accept => {
      editor.edit(track, field);
      track[field] = "/hand-picked";
      accept("/discarded");
    });
    expect(track[field]).toBe("/hand-picked");
  }
  await editor.upload(track, "source", wav, async accept => {
    editor.edit(track, "duration");
    track.duration = 35;
    accept("/ok.wav");
  });
  expect(track.source).toBe("/ok.wav");
  expect(track.duration).toBe(35);
  expect(pending).toHaveLength(0);
});

test("closing the form invalidates all pending transfers and suppresses their notifications", async () => {
  const { track, pending, reports, editor } = fixture();
  const second = { ...track };
  const first = editor.probe(track);
  const other = editor.probe(second);
  await editor.upload(track, "cover", wav, async accept => {
    editor.reset();
    accept("/discarded");
  });
  for (const item of pending) {
    expect(item.signal.aborted).toBe(true);
    item.resolve(null);
  }
  await Promise.all([first, other]);
  expect(track.cover).toBe("/cover.png");
  expect(reports).toEqual([]);
});

test("admin playback and source choices remain distinct in all four languages", async () => {
  for (const locale of ["zh_CN", "zh_TW", "en", "ja"]) {
    const copy = await loadAdminText(locale);
    const music = copy.musicSettings;
    expect(new Set([copy.musicResume, copy.musicRestart, copy.musicFirst]).size).toBe(3);
    expect(new Set([music.local, music.meting, music.mixed]).size).toBe(3);
    for (const text of Object.values(music)) expect(text.trim()).not.toBe("");
  }
});
