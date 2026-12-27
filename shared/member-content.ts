interface MemberBlockResult {
  content: string;
  hasMemberContent: boolean;
}

// Accept common misspellings conservatively when reading. The editor still
// flags them before publishing so authored Markdown stays portable.
const loginMarker = /^\s*(:{3,})\s*login\s*$/i;
const canonicalLogin = /^\s*:{3,}\s+login\s*$/;

function codeLine() {
  let fence = "";
  return (line: string) => {
    const code = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!code) return !!fence;
    const [, marker, tail] = code;
    if (!fence && (marker[0] === "~" || !tail.includes("`"))) fence = marker;
    else if (marker[0] === fence[0] && marker.length >= fence.length && !tail.trim()) fence = "";
    return true;
  };
}

/** Fenced examples do not create live links or access directives. */
export function outsideExamples(text: string) {
  if (!text.includes("```") && !text.includes("~~~")) return text;
  const inCode = codeLine();
  return text.split(/\r\n?|\n/).filter(line => !inCode(line)).join("\n");
}
export function malformedLogin(text: string) {
  if (!text.includes(":::")) return false;
  return outsideExamples(text).split(/\r\n?|\n/).some(line => loginMarker.test(line) && !canonicalLogin.test(line));
}

/**
 * Standalone ::: login / ::: containers in Markdown. Code samples are literal.
 * An unfinished block stays private through EOF. Parse the visibility flag and
 * text together so code examples never trigger a sign-in prompt.
 */
export function parseMemberContent(
  source: string,
  authenticated: boolean,
  placeholder = true,
  onVisibleLine?: (start: number, end: number) => void,
): MemberBlockResult {
  if (!source.includes(":::")) {
    onVisibleLine?.(0, source.length);
    return { content: source, hasMemberContent: false };
  }

  const output: string[] = [];
  const containers: { member: boolean; width: number }[] = [];
  let hasMemberContent = false;
  const inCode = codeLine();
  let offset = 0;

  for (const line of source.split(/\r\n?|\n/)) {
    const start = offset;
    const end = start + line.length;
    offset = end + (source.startsWith("\r\n", end) ? 2 : 1);
    if (inCode(line)) {
      if (!containers.length || authenticated) {
        output.push(line);
        onVisibleLine?.(start, end);
      }
      continue;
    }

    const login = loginMarker.exec(line);
    if (login) {
      hasMemberContent = true;
      if (!containers.length && !authenticated && placeholder) {
        output.push("\n> 🔒 此处内容登录后可见。\n");
      }
      containers.push({ member: true, width: login[1].length });
      continue;
    }
    if (containers.length) {
      // A nested tip/collapse must not end the enclosing login block.
      const nested = /^\s*(:{3,})\s*[A-Za-z][\w-]*/.exec(line);
      if (nested) containers.push({ member: false, width: nested[1].length });
      const closing = /^\s*(:{3,})\s*$/.exec(line);
      if (closing && closing[1].length >= containers[containers.length - 1].width) {
        if (containers.pop()!.member) continue;
      }
    }
    if (!containers.length || authenticated) {
      output.push(line);
      onVisibleLine?.(start, end);
    }
  }
  return { content: hasMemberContent ? output.join("\n") : source, hasMemberContent };
}

/** Only the complete document can tell whether a selection begins or ends
 * inside a member container. Never guess from the selected substring. */
export function publicSelection(source: string, from: number, to: number): string | null {
  if (from < 0 || to > source.length || from >= to) return null;
  let cursor = from;
  parseMemberContent(source, false, false, (start, end) => {
    if (cursor >= to || cursor < start || cursor > end) return;
    cursor = end + (source.startsWith("\r\n", end) ? 2 : 1);
  });
  return cursor >= to ? source.slice(from, to) : null;
}

export function memberContent(source: string, authenticated: boolean, placeholder = true): string {
  return parseMemberContent(source, authenticated, placeholder).content;
}

export function hasMemberContent(source: string): boolean {
  return parseMemberContent(source, false, false).hasMemberContent;
}

/** Filter post fields before URLs are signed, including nested list and unlock envelopes. */
export function filterPostPayload(value: unknown, authenticated: boolean): unknown {
  if (Array.isArray(value)) return value.map(item => filterPostPayload(item, authenticated));
  if (!value || typeof value !== "object") return value;
  let containsBlock = false;
  const fields = Object.entries(value).map(([key, item]) => {
    if (key === "content" && typeof item === "string") {
      const parsed = parseMemberContent(item, authenticated);
      containsBlock = parsed.hasMemberContent;
      return [key, parsed.content];
    }
    if (key === "description" && typeof item === "string") {
      return [key, memberContent(item, authenticated)];
    }
    return [key, filterPostPayload(item, authenticated)];
  });
  const filtered = Object.fromEntries(fields);
  if (containsBlock) filtered.hasMemberContent = true;
  return filtered;
}
