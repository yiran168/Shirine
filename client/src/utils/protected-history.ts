type SessionUser = { id: number; role: string; workspaceAccess?: string | null };

/** A back/forward cache entry can include the entire old DOM, even an open
 * lightbox. Keep it hidden until the server has rechecked the session. */
export function createProtectedHistory(
  doc: Pick<Document, "querySelector" | "documentElement">,
  currentUser: () => SessionUser | null,
  verify: () => Promise<SessionUser | null>,
  reload: () => void,
) {
  let revision = 0;
  let previousDisplay: { value: string; priority: string } | undefined;

  function conceal() {
    const content = doc.querySelector("[data-protected-content]");
    if (content && !previousDisplay) {
      const style = doc.documentElement.style;
      previousDisplay = { value: style.getPropertyValue("display"), priority: style.getPropertyPriority("display") };
      style.setProperty("display", "none", "important");
    }
    return content;
  }

  function reauthorize() {
    revision++;
    conceal();
    reload();
  }

  function hide(event: PageTransitionEvent) {
    revision++;
    if (event.persisted) conceal();
  }

  async function restore(event: PageTransitionEvent) {
    if (!event.persisted) return;
    const content = conceal();
    if (!content) {
      if (previousDisplay) reauthorize();
      return;
    }
    // Reader pages can have separate grants that expire independently of login.
    const viewer = currentUser();
    if (viewer && (viewer.role === "admin" || viewer.role === "superadmin") &&
        content.getAttribute("data-protected-content") === "admin") {
      const { id, role, workspaceAccess } = viewer;
      const attempt = ++revision;
      let verified: SessionUser | null = null;
      try { verified = await verify(); } catch { /* Require a fresh document on failure. */ }
      if (attempt !== revision) return;
      const now = currentUser();
      if (verified?.id === id && verified.role === role && verified.workspaceAccess === workspaceAccess &&
          now?.id === id && now.role === role && now.workspaceAccess === workspaceAccess && previousDisplay) {
        // Retain the same administrator's unsaved editor contents.
        doc.documentElement.style.setProperty("display", previousDisplay.value, previousDisplay.priority);
        previousDisplay = undefined;
        return;
      }
    }
    reauthorize();
  }

  return { hide, restore, reauthorize };
}
