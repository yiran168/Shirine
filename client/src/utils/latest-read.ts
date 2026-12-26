/** One owner per view. Aborting a fetch cannot recall an already queued result.
 * Revoke its right to commit before sending the abort event. */
export function createLatestRead() {
  let active: AbortController | undefined;

  function cancel() {
    const previous = active;
    active = undefined;
    previous?.abort();
  }

  async function read<T>(
    load: (controller: AbortController) => Promise<T | null>,
    commit: (value: T | null) => void,
  ) {
    const previous = active;
    const controller = active = new AbortController();
    previous?.abort();
    if (active !== controller) return;
    const { signal } = controller;
    let result: T | null;
    // Some transports complete after abort or wait indefinitely. Settle the
    // caller promptly on timeout, even when the transport ignores the signal.
    let stop!: () => void;
    const stopped = new Promise<null>(resolve => { stop = () => resolve(null); });
    signal.addEventListener("abort", stop, { once: true });
    try {
      result = await Promise.race([load(controller), stopped]);
    } catch {
      result = null;
    } finally {
      signal.removeEventListener("abort", stop);
    }
    if (active !== controller) return;
    active = undefined;
    commit(signal.aborted ? null : result);
  }

  return { read, cancel };
}
