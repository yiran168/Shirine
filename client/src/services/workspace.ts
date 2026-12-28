import { request } from "./api";
import { readerHeaders } from "./session-headers";

// Capture the displayed account once. A cookie change in another tab must
// never transfer ownership of pending edits, media or backup requests.
export function createWorkspaceRequest(actor: number | null) {
  const identity = readerHeaders(actor);
  return function send<T = unknown>(path: string, options: RequestInit = {}) {
    let signal = options.signal;
    if ((!options.method || options.method === "GET") && typeof AbortSignal.timeout === "function" &&
        typeof AbortSignal.any === "function") {
      const deadline = AbortSignal.timeout(30_000);
      signal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    }
    const headers = new Headers(options.headers);
    headers.delete("X-Shirine-Reader");
    return request<T>(path, {
      ...options, signal, cache: "no-store", headers: { ...Object.fromEntries(headers), ...identity },
    });
  };
}
export type WorkspaceRequest = ReturnType<typeof createWorkspaceRequest>;
