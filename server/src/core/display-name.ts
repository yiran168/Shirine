const lineBreaksAndControls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;

// Match maxlength on both the signup and profile forms. An omitted signup
// nickname falls back to the username. Profile edits require a nonempty name.
export function validDisplayName(value: unknown, optional = false): value is string {
  return typeof value === "string" && (optional || value.trim().length > 0)
    && value.trim().length <= 64 && !lineBreaksAndControls.test(value);
}

export function providerDisplayName(value: unknown, provider: string): string {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/gu, " ").trim() : "";
  // Don't split an emoji at the UTF-16 length limit.
  return text.slice(0, 64).replace(/[\ud800-\udbff]$/, "").trim() || `${provider} 用户`;
}
