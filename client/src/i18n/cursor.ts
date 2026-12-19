import Key from "./i18nKey";
import { i18n } from "./translation";

// Share translated labels with the client-only dashboard without sending
// the full ten-language site dictionary to the admin login screen.
export function cursorLabels(lang?: string) {
  return {
    title: i18n(Key.cursorEffect, lang),
    follow: i18n(Key.cursorFollow, lang),
    strength: i18n(Key.cursorIntensity, lang),
    paused: i18n(Key.cursorPaused, lang),
    mouseOnly: i18n(Key.cursorMouseOnly, lang),
    styles: {
      white: i18n(Key.cursorWhite, lang),
      theme: i18n(Key.cursorTheme, lang),
      stars: i18n(Key.cursorStars, lang),
      ripple: i18n(Key.cursorRipple, lang),
      fireflies: i18n(Key.cursorFireflies, lang),
    },
  };
}
export type CursorLabels = ReturnType<typeof cursorLabels>;
