// Keep tiny, always co-loaded helpers together. Only the browser build uses
// these groups. Pages must remain a single server module, and the admin login
// must not pull public translations, account dialogs, or the editor.
const groups = [
  { name: "client", test: /\/(?:svelte\/src\/(?:internal\/(?:client|disclose-version)|constants)|vite\/preload-helper|rolldown\/runtime)/ },
  {
    name: "auth",
    test: /\/(?:src\/(?:stores\/auth(?:\.svelte)?|utils\/(?:protected-history|browser-storage|motion|navigation-menu|writing-page|modal-dialog|media-refresh|interaction-feedback|glass)|i18n\/(?:current-language|permission|userMenu|language-options))|shared\/(?:appearance|workspace-access|cursor-effect))\.ts$/,
  },
  { name: "selection-motion", test: /\/(?:src\/utils\/selection-motion|shared\/page-path)\.ts$/ },
  {
    name: "reader",
    test: /\/(?:src\/(?:utils\/(?:content-date|copy-page-link|date-utils|fancybox-config|fancybox-runtime|layout-mode|masonry|permalink-utils|url-utils|snackbar|nav-utils)|i18n\/i18nKey|config\/(?:navBar|devices|projects|skills|timeline|postList|permalink)Config)|shared\/(?:navigation|profile-links))\.ts$/,
  },
  {
    name: "mascot",
    test: /\/(?:src\/(?:utils\/mascot-(?:position|visibility)|constants\/constants)|shared\/mascot-models)\.ts$/,
  },
  {
    name: "music-controls",
    test: /\/src\/(?:config\/musicConfig|utils\/music\/(?:stage|lyrics|initial-state))\.ts$/,
  },
];

export const browserChunks = {
  name: "shirine-browser-chunks",
  apply: "build",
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
