/**
 * A module download is shared by adjacent opens, a document request never is.
 * Returning the signal synchronously lets the caller start reading immediately.
 */
export function createEditorLoad<T>(
  load: () => Promise<T>,
  ready: (tools: T) => void,
  failed: () => void,
) {
  let active: AbortController | undefined;
  let pending: Promise<T> | undefined;
  let loaded = false;

  function cancel() {
    active?.abort();
    active = undefined;
  }

  function open() {
    cancel();
    const current = new AbortController();
    active = current;
    if (!loaded) {
      pending ??= load();
      void pending.then(tools => {
        if (current.signal.aborted) return;
        loaded = true;
        ready(tools);
      }, () => {
        pending = undefined;
        if (current.signal.aborted) return;
        current.abort();
        failed();
      });
    }
    return current.signal;
  }

  return { open, cancel };
}
