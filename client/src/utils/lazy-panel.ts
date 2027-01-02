export type PanelName =
  | "AuthModal" | "AvatarModal" | "UserDrawer" | "AdminDashboard" | "Workbench"
  | "QuickFindDialog" | "Intelligence" | "Operations" | "ControlDesk" | "EditionCenter" | "Maintenance" | "Backup" | "Series"
  | "WritingList" | "AlbumWorkspace" | "PageWorkspace" | "FriendWorkspace" | "MemberWorkspace"
  | "SystemSettings" | "account-settings" | "StorageSettings" | "NavigationSettings"
  | "DiscussionModeration" | "MediaLibrary" | "WritingGuide" | "LegacyWritingGuide"
  | "ContentPerformance" | "DeploymentPanel" | "UploadReview" | "MarkdownImport"
  | "TaxonomyManager" | "WritingEditor" | "rich-editor" | "PostStudio" | "MomentComposer" | "PublicationChecks"
  | "Projects" | "Devices" | "Skills" | "Compass" | "Anime" | "Timeline";

// Only use a new preload created by this import. Never import a URL from a
// browser error, page content, the query string or an external asset host.
export function panelEntry(name: PanelName, href: string, origin: string): string | undefined {
  const path = href.slice(origin.length);
  const match = /^\/_astro\/([a-zA-Z]+(?:-[a-zA-Z]+)*)\.[\w-]{5,32}\.js$/.exec(path);
  if (href.startsWith(origin) && match?.[1] === name) return path;
}

// Vite remembers a stylesheet URL even when its download failed. A second
// import can then succeed with no styles. Keep the links added synchronously
// by this import and repair only its missing styles on subsequent attempts.
export function lazyPanel<T extends object>(
  name: PanelName, load: () => Promise<T>, onFailure?: (error: unknown) => void,
) {
  let ready: T | undefined;
  let loading: Promise<T> | undefined;
  let entry: string | undefined;
  let retries = 0;
  let scriptFailed = false;
  const styles = new Set<HTMLLinkElement>();
  const links = () => document.head.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"],link[rel="modulepreload"],link[rel="preload"][as="script"]',
  );

  async function prepare() {
    if (styles.size) {
      const repairs = await Promise.allSettled([...styles].map(link => {
        const retry = link.cloneNode(false) as HTMLLinkElement;
        styles.delete(link);
        styles.add(retry);
        return new Promise<void>((resolve, reject) => {
          retry.onload = () => { styles.delete(retry); resolve(); };
          retry.onerror = () => reject(new Error("Unable to preload CSS for " + retry.href));
          if (link.isConnected) link.replaceWith(retry);
          else document.head.appendChild(retry);
        }).finally(() => { retry.onload = retry.onerror = null; });
      }));
      const failed = repairs.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
    }
    const previous = new Set(links());
    // WebKit can remember a failed module request even after a page reload.
    // Change only the entry URL on a user retry. The original shared chunks
    // keep their identities, including Svelte's runtime and the session store.
    const imported: Promise<T> = entry && scriptFailed
      ? import(/* @vite-ignore */ entry + "?retry=" + (++retries))
      : load();
    // Chromium can expose an empty link.sheet even for a network failure.
    // Only an actual load event confirms that this stylesheet is usable.
    for (const link of links()) {
      if (previous.has(link)) continue;
      if (link.rel !== "stylesheet") {
        const candidate = panelEntry(name, link.href, location.origin);
        if (candidate && !entry) {
          entry = candidate;
          link.addEventListener("error", () => { scriptFailed = true; }, { once: true });
        }
        continue;
      }
      // Vite waits for all of a panel's styles. A slow sibling can delay
      // the rejection well past the global watcher's timeout. Claim just
      // these links up front, including the clones made by a manual retry.
      link.setAttribute("data-shirine-panel-style", "");
      styles.add(link);
      link.addEventListener("load", () => styles.delete(link), { once: true });
    }
    try {
      ready = await imported;
    } catch (error) {
      // Vite waits for styles before importing the module. A CSS failure
      // alone leaves the original script preload available for reuse.
      if (!styles.size) scriptFailed = true;
      throw error;
    }
    styles.clear();
    return ready;
  }

  // A rapid cancellation and re-entry shares the pending import. Once
  // resolved, return the module synchronously so Svelte skips its fallback.
  return () => ready ?? (loading ??= prepare()
    .catch(error => { onFailure?.(error); throw error; })
    .finally(() => { loading = undefined; }));
}
