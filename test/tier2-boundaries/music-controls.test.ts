import { expect, test } from "bun:test";
import Key from "../../client/src/i18n/i18nKey";
import { getTranslation } from "../../client/src/i18n/translation";
import { nowPlaying, playbackAction } from "../../client/src/utils/music/controls";

const idle = { status: "idle", error: null, currentTime: 0, pendingPlay: false } as const;
const saved = { ...idle, status: "paused", currentTime: 88, resumePending: true } as const;

test("music controls agree on how a click handles pending playback, errors and saved positions", () => {
  expect(playbackAction(idle)).toBe(Key.musicPlay);
  expect(playbackAction({ ...idle, status: "loading" })).toBe(Key.musicPlay);
  expect(playbackAction(saved)).toBe(Key.musicResume);
  expect(playbackAction({ ...saved, currentTime: 0 })).toBe(Key.musicPlay);
  expect(playbackAction({ ...saved, status: "playing" })).toBe(Key.musicPause);
  expect(playbackAction({ ...saved, status: "loading", pendingPlay: true })).toBe(Key.musicPause);
  expect(playbackAction({ ...saved, status: "error", error: "source-unavailable" })).toBe(Key.musicRetry);
  expect(playbackAction({ ...saved, status: "error", error: "autoplay-blocked" })).toBe(Key.musicErrorAutoplayBlocked);
});

test("the music room, sidebar and floating controls can use the reader dictionary in all supported languages", () => {
  const title = "Ocean $& $' $`";
  for (const code of ["zh_CN", "zh_TW", "en", "ja", "es", "id", "ko", "th", "tr", "vi"]) {
    const labels = getTranslation(code);
    for (const label of [labels.musicPlay, labels.musicPause, labels.musicPrevious, labels.musicNext,
      labels.musicResume, labels.musicRestart, labels.musicRetry, labels.musicErrorAutoplayBlocked,
      labels.musicLyrics, labels.musicLyricsLoading, labels.musicStageEmpty]) {
      expect(label.trim()).not.toBe("");
    }
    expect(new Set([labels.musicPlay, labels.musicPause, labels.musicRetry, labels.musicResume, labels.musicRestart]).size).toBe(5);
    expect(nowPlaying(labels.musicNowPlaying, title)).toContain(title);
    expect(nowPlaying(labels.musicNowPlaying, title)).not.toContain("{title}");
  }
  expect(getTranslation("ja-JP")[playbackAction(saved)]).toBe("続きから再生");
  expect(getTranslation("en-GB")[playbackAction(saved)]).toBe("Resume");
});
