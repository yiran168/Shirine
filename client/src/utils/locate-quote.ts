export function citedText(comment: string) {
  return /^「([\s\S]{1,350}?)」(?:\r?\n|$)/u.exec(comment)?.[1]?.trim() || "";
}
export function locateQuote(key: string, excerpt: string) {
  if (!/^post:\d+$/.test(key) || !excerpt) return false;
  const body = document.querySelector<HTMLElement>(
    '[data-public-read="' + key + '"]:not([data-protected-content=true]) .custom-md',
  );
  if (!body) return false;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes: { start: number; end: number; node: Node }[] = [];
  let text = "",
    next: Node | null;
  while ((next = walker.nextNode())) {
    const start = text.length;
    text += next.textContent || "";
    if (text.length > start) nodes.push({ node: next, start, end: text.length });
  }
  const from = text.indexOf(excerpt),
    to = from + excerpt.length;
  const start = nodes.find((x) => x.start <= from && x.end > from),
    end = nodes.find((x) => x.start < to && x.end >= to);
  if (!start || !end) return false;
  const range = document.createRange();
  range.setStart(start.node, from - start.start);
  range.setEnd(end.node, to - end.start);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  const el = start.node.parentElement?.closest("p,li,blockquote,pre,h2,h3,h4") || start.node.parentElement;
  el?.scrollIntoView({ block: "center" });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    el?.animate?.([{ backgroundColor: "var(--primary-container)" }, { backgroundColor: "transparent" }], {
      duration: 2200,
    });
  return true;
}
