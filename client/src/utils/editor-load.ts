import type { DocumentKind } from "../../../shared/writing";

/** An adjacent open can reuse the module for its surface. The document,
 * cancellation ownership and errors always belong to the current visit. */
export function createEditorLoad<T>(
  load: (kind: DocumentKind) => Promise<T>,
  ready: (tools: T) => void,
  failed: () => void,
) {
  let active: AbortController | undefined;
  const pending = new Map<DocumentKind, Promise<T>>();
  const loaded = new Map<DocumentKind, T>();

  function cancel() {
    active?.abort();
    active = undefined;
  }

  function open(kind: DocumentKind) {
    cancel();
    const current = active = new AbortController();
    if (loaded.has(kind)) {
      ready(loaded.get(kind)!);
      return current.signal;
    }
    let promise = pending.get(kind);
    if (!promise) {
      promise = load(kind);
      pending.set(kind, promise);
    }
    void promise.then(tools => {
      pending.delete(kind);
      loaded.set(kind, tools);
      if (!current.signal.aborted) ready(tools);
    }, () => {
      if (pending.get(kind) === promise) pending.delete(kind);
      if (current.signal.aborted) return;
      current.abort();
      failed();
    });
    return current.signal;
  }

  return { open, cancel };
}
