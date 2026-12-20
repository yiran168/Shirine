export interface LanguageOption {
  code: string;
  name: string;
  label: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "zh_CN", name: "简体中文", label: "简" },
  { code: "zh_TW", name: "繁體中文", label: "繁" },
  { code: "en", name: "English", label: "EN" },
  { code: "ja", name: "日本語", label: "日" },
];
