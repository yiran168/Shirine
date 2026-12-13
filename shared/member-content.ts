interface MemberBlockResult {
  content: string;
  hasMemberContent: boolean;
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
): MemberBlockResult {
  if (!source.includes(":::")) return { content: source, hasMemberContent: false };

  const output: string[] = [];
  const containers: { member: boolean; width: number }[] = [];
  let hasMemberContent = false;
  let fence = "";
  let fenceLength = 0;

  for (const line of source.split(/\r\n?|\n/)) {
    const code = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence || code) {
      if (code) {
        const [, marker, tail] = code;
        if (!fence && (marker[0] === "~" || !tail.includes("`"))) {
          fence = marker[0];
          fenceLength = marker.length;
        } else if (marker[0] === fence && marker.length >= fenceLength && !tail.trim()) {
          fence = "";
        }
      }
      if (!containers.length || authenticated) output.push(line);
      continue;
    }

    const login = /^\s*(:{3,})\s+login\s*$/.exec(line);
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
    if (!containers.length || authenticated) output.push(line);
  }
  return { content: hasMemberContent ? output.join("\n") : source, hasMemberContent };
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
