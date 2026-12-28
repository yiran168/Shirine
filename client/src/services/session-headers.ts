// Identify the account displayed by the control, including a signed-out
// viewer. This header never replaces server-side session authentication.
export function readerHeaders(viewer: number | null) {
  return { "X-Shirine-Reader": String(viewer ?? "guest") };
}
