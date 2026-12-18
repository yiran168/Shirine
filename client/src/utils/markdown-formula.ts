// Keep TeX as escaped text on the server. Only pages that actually contain
// formulas need the font files or the renderer in the browser.
export function registerFormulas(md: any) {
  const wrap = (text: string, display: boolean) => {
    const tag = display ? "div" : "span";
    const marker = display ? "$$" : "$";
    return `<${tag} data-shirine-math="${display ? "block" : "inline"}">${marker}${md.utils.escapeHtml(text)}${marker}</${tag}>`;
  };
  md.inline.ruler.before("escape", "math_inline", (state: any, silent: boolean) => {
    const start = state.pos;
    const src: string = state.src;
    if (src[start] !== "$" || src[start - 1] === "$" || !src[start + 1] || /[\s$]/.test(src[start + 1])) return false;
    const limit = Math.min(state.posMax, start + 4098);
    let end = start + 1;
    for (; end < limit; end++) {
      if (src[end] === "\n") return false;
      if (src[end] === "\\") { end++; continue; }
      if (src[end] === "$") break;
    }
    if (end >= limit || end <= start + 1 || /\s/.test(src[end - 1]) || /[\d$]/.test(src[end + 1] || "")) return false;
    if (!silent) {
      const token = state.push("math_inline", "span", 0);
      token.content = src.slice(start + 1, end);
    }
    state.pos = end + 1;
    return true;
  });
  md.block.ruler.before("paragraph", "math_block", (state: any, start: number, end: number, silent: boolean) => {
    if (state.sCount[start] - state.blkIndent >= 4) return false;
    const initial = state.bMarks[start] + state.tShift[start];
    const first = state.src.slice(initial, state.eMarks[start]).trimEnd();
    if (!first.startsWith("$$")) return false;
    let last = start;
    if (first === "$$") {
      while (++last < end && state.eMarks[last] - initial <= 8192) {
        const line = state.src.slice(state.bMarks[last] + state.tShift[last], state.eMarks[last]).trimEnd();
        if (line === "$$") break;
        if (/^(?:`{3,}|~{3,}|:{2,})/.test(line)) return false;
      }
      if (last >= end || state.eMarks[last] - initial > 8192) return false;
    } else if (!first.endsWith("$$") || first.length > 8192) return false;
    const text = last === start ? first.slice(2, -2).trim() : state.getLines(start + 1, last, state.blkIndent, false).trim();
    if (!text) return false;
    if (silent) return true;
    const token = state.push("math_block", "div", 0);
    token.map = [start, last + 1];
    token.content = text;
    state.line = last + 1;
    return true;
  }, { alt: ["paragraph"] });
  md.renderer.rules.math_inline = (tokens: any[], index: number) => wrap(tokens[index].content, false);
  md.renderer.rules.math_block = (tokens: any[], index: number) => wrap(tokens[index].content, true) + "\n";
}
