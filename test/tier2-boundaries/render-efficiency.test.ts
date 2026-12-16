import { describe, expect, test } from "bun:test";
import I18nKey from "../../client/src/i18n/i18nKey";
import { getTranslation, normalizeUiLanguage } from "../../client/src/i18n/translation";
import {
  formatInstantDateInTimeZone,
  formatInstantDateTimeInTimeZone,
  getDateParts,
  isValidTimeZone,
  validatePublicationMetadata,
} from "../../client/src/utils/content-date";
import { getPostDateParts, getPostNumericId } from "../../client/src/utils/permalink-utils";

describe("Per-request rendering and fixed URLs", () => {
  test("changing the formatter's zone never carries dates across visits", () => {
    const instant = new Date("2026-12-31T16:02:09.000Z");
    for (const zone of ["Asia/Shanghai", "UTC", "Asia/Shanghai"]) {
      const east = zone === "Asia/Shanghai";
      expect(formatInstantDateTimeInTimeZone(instant, zone)).toBe(east ? "2027-01-01 00:02" : "2026-12-31 16:02");
      const parts = getDateParts(instant, zone);
      expect(parts.second).toBe("09");
      expect(parts).toEqual(getPostDateParts(instant, instant, zone));
      expect(isValidTimeZone("Invalid/Zone")).toBe(false);
      expect(() => getDateParts(instant, "Invalid/Zone")).toThrow("Invalid IANA time zone");
      expect(formatInstantDateInTimeZone(instant, zone)).toBe(east ? "2027-01-01" : "2026-12-31");
    }
  });

  test("date-only permalinks do not shift at midnight and timestamps follow DST", () => {
    const published = new Date("2026-03-08T00:00:00Z");
    const zone = "America/New_York";
    expect(getPostDateParts(published, undefined, zone)).toEqual({
      year: "2026", month: "03", day: "08", hour: "00", minute: "00", second: "00",
    });
    expect(getPostDateParts(published, published, zone).day).toBe("07");
    const before = new Date("2026-03-08T06:59:59Z");
    const after = new Date("2026-03-08T07:00:00Z");
    expect(getPostDateParts(published, before, zone).hour).toBe("01");
    expect(getPostDateParts(published, after, zone).hour).toBe("03");
    expect(() => validatePublicationMetadata({ id: "qa", data: { published, publishedAt: after } }, zone)).not.toThrow();
    expect(() => validatePublicationMetadata({ id: "qa", data: { published, publishedAt: published } }, zone))
      .toThrow("outside its published calendar date");
  });

  test("an identically named local entry never inherits another post's database ID", () => {
    const fallback = getPostNumericId("shared-slug");
    for (const id of [500001, 500007]) {
      expect(getPostNumericId("shared-slug", id)).toBe(id);
      expect(getPostNumericId("shared-slug")).toBe(fallback);
      expect(getPostNumericId("shared-slug", 0)).toBe(fallback);
    }
  });

  test("all calendar locales have a date template and arbitrary language values are ignored", () => {
    for (const lang of ["zh_CN", "zh_TW", "en", "es", "id", "ja", "ko", "th", "tr", "vi"]) {
      expect(normalizeUiLanguage(lang.replace("_", "-"))).toBe(lang);
      const message = getTranslation(lang)[I18nKey.calendarEmpty];
      expect(message.match(/\{date\}/g)).toHaveLength(1);
      if (lang !== "zh_CN") expect(message).not.toBe(getTranslation("zh_CN")[I18nKey.calendarEmpty]);
    }
    for (const lang of ["", null, undefined, "constructor", "en-invalid", "zh----CN"]) {
      expect(normalizeUiLanguage(lang)).toBeUndefined();
    }
    expect(normalizeUiLanguage("zh-tw")).toBe("zh_TW");
    expect(normalizeUiLanguage("EN-GB")).toBe("en_GB");
  });
});
