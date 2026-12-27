import { expect, test } from "bun:test";
import {
  albumPhotoCount, dictionaryCode, getTranslation, normalizeUiLanguage,
} from "../../client/src/i18n/translation";
import { adminNavigationLabels } from "../../client/src/i18n/navigation-labels";
import { getDictionary } from "../../client/src/i18n/dictionaries";

test("regional preferences keep their region for formatting and reuse the appropriate UI dictionary", () => {
  for (const [choice, region, code] of [
    ["EN-gb", "en_GB", "en"], ["en-US", "en_US", "en"], ["en_AU", "en_AU", "en"],
    ["ja-jp", "ja_JP", "ja"], ["ZH-tw", "zh_TW", "zh_TW"], ["zh-cn", "zh_CN", "zh_CN"],
    ["ko_KR", "ko_KR", "ko"], ["th_TH", "th_TH", "th"], ["vi-vn", "vi_VN", "vi"],
    ["tr-tr", "tr_TR", "tr"], ["id", "id", "id"], ["es", "es", "es"],
  ] as const) {
    expect(normalizeUiLanguage(choice)).toBe(region);
    expect(dictionaryCode(choice)).toBe(code);
    expect(getTranslation(choice)).toBe(getDictionary(code));
  }
  for (const key of ["__proto__", "constructor", "en<script>", "en-GB-x", "unsupported"]) {
    expect(normalizeUiLanguage(key)).toBeUndefined();
    expect(getTranslation(key)).toBe(getDictionary("zh_CN"));
  }
});

test("album plurals do not depend on identity of serialized dictionaries", () => {
  expect(albumPhotoCount(1, "en-gb")).toBe("1 photo");
  expect(albumPhotoCount(2, "en")).toBe("2 photos");
  expect(albumPhotoCount(1, "es")).toBe("1 foto");
  expect(albumPhotoCount(0, "es")).toBe("0 fotos");
  expect(albumPhotoCount(1, "zh-TW")).toBe("1 " + getTranslation("zh_TW").albumsPhotos);
});


test("the editor gets only the navigation labels for the supported admin languages", () => {
  const labels = adminNavigationLabels();
  expect(Object.keys(labels).sort()).toEqual(["en", "ja", "zh_CN", "zh_TW"]);
  for (const [code, entries] of Object.entries(labels)) {
    const source = getTranslation(code);
    expect(Object.keys(entries)).toHaveLength(15);
    for (const [key, value] of Object.entries(entries)) {
      expect(value).toBeTruthy();
      expect(value).toEqual(source[key as keyof typeof source]);
    }
  }
  expect(JSON.stringify(labels).length).toBeLessThan(1600);
});
