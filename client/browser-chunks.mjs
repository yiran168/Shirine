// Keep tiny, always co-loaded helpers together. Only the browser build uses
// these groups. Pages must remain a single server module, and the admin login
// must not pull public translations, account dialogs, or the editor.
const groups = [
  { name: "client", test: /\/(?:svelte\/src\/(?:internal\/(?:client|disclose-version)|constants)|vite\/preload-helper|rolldown\/runtime)/ },
  {
    name: "auth",
    test: /\/(?:src\/(?:stores\/auth(?:\.svelte)?|utils\/(?:protected-history|browser-storage|motion|navigation-menu|writing-page|modal-dialog|media-refresh|interaction-feedback|glass)|i18n\/(?:current-language|permission|userMenu|language-options))|shared\/(?:appearance|workspace-access|cursor-effect))\.ts$|\/i18n\/i18nKey-runtime\.mjs$/,
  },
  // Share the navigation and its icon paths with the lazy search dialog.
  // Neither the public toolbar nor sign-in needs the admin menu.
  { name: "admin-navigation", test: /\/src\/components\/admin\/admin-tabs\.ts$/ },
  // Keep the offline registry independent of both reader and admin labels.
  { name: "OfflineIcon", test: /\/(?:src\/utils\/page-icons\.ts|@iconify\/svelte\/dist\/(?:offline-functions\.js|OfflineIcon\.svelte))$/ },
  // Toolbar navigation, appearance and search helpers are also used by
  // the dashboard. Keep them separate from login and translated labels.
  { name: "toolbar", test: /\/(?:src\/utils\/(?:selection-motion|cursor-settings\.svelte|cursor-effects)|shared\/(?:page-path|content-excerpt))\.ts$/ },
  // Do not make every icon (including provider buttons) import the palette.
  { name: "Icon", test: /\/src\/components\/atoms\/display\/Icon\.svelte$/ },
  // These two controls share the palette entry and their CSS fits in
  // the same inline block as the original adjacent component styles.
  { name: "palette-controls", test: /\/src\/components\/atoms\/selection\/(?:SegmentedButton|Slider)\.svelte$/ },
  {
    name: "reader",
    test: /\/(?:src\/(?:services\/reader-tools|utils\/(?:active-page|content-date|copy-page-link|date-utils|fancybox-config|fancybox-runtime|layout-mode|masonry|permalink-utils|reading-view|url-utils|snackbar)|i18n\/i18nKey|config\/(?:postList|permalink)Config)|shared\/profile-links)\.ts$/,
  },
  {
    name: "mascot",
    test: /\/(?:src\/(?:utils\/mascot-(?:position|preferences|visibility)|constants\/constants)|shared\/mascot-models)\.ts$/,
  },
  {
    name: "music-controls",
    test: /\/src\/(?:config\/musicConfig|utils\/music\/(?:stage|lyrics|controls|initial-state))\.ts$/,
  },
];

export const browserChunks = {
  name: "shirine-browser-chunks",
  apply: "build",
  load(id) {
    // Keep Node tooling and SSR multilingual. A reader only needs its own
    // interface. The admin preview has its own small set of menu labels.
    if (this.environment.name === "client" && id.replaceAll("\\", "/").endsWith("/src/i18n/dictionaries.ts")) {
      return 'export { getDictionary } from "./page-dictionary.ts";';
    }
  },
  outputOptions(options) {
    if (this.environment.name !== "client" || options.codeSplitting === false) return;
    const existing = options.codeSplitting || {};
    options.codeSplitting = { ...existing, groups: [
      ...(existing.groups || []),
      ...groups,
    ] };
    return options;
  },
};
