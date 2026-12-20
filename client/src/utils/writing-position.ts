// Preserve a section and its relative line when columns reflow. Looking up
// headings by index also works for duplicate titles and Setext syntax.
type Heading = { start: number };
export type ReadingPoint = { index: number; fraction: number; progress: number };
type Layout = { height: number; count: number; at: (index: number) => number };
const unit = (n: number) => Math.max(0, Math.min(1, n));

export function readingPoint({ height, count, at }: Layout, offset: number): ReadingPoint {
  let start = -1;
  let end = count;
  while (end - start > 1) {
    const mid = Math.floor((start + end) / 2);
    if (at(mid) <= offset + 2) start = mid;
    else end = mid;
  }
  const top = start < 0 ? 0 : at(start);
  const bottom = end === count ? height : at(end);
  return {
    index: start,
    fraction: unit((offset - top) / Math.max(1, bottom - top)),
    progress: unit(offset / Math.max(1, height)),
  };
}

export function readingOffset({ height, count, at }: Layout, point: ReadingPoint) {
  if (!count || point.index >= count) return height * point.progress;
  const top = point.index < 0 ? 0 : at(point.index);
  const bottom = point.index + 1 < count ? at(point.index + 1) : height;
  return top + (bottom - top) * point.fraction;
}

// Only create this mirror on explicit navigation. A Range on the same text
// node can measure any wrapped source line without reflowing every prefix.
function sourceLines(field: HTMLTextAreaElement) {
  const style = getComputedStyle(field);
  const mirror = document.createElement("div");
  mirror.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;box-sizing:border-box;border:0;white-space:pre-wrap;contain:layout style paint;";
  mirror.style.width = field.clientWidth + "px";
  for (const name of ["padding", "font", "lineHeight", "letterSpacing", "wordSpacing", "overflowWrap", "wordBreak", "tabSize", "direction"] as const) {
    mirror.style[name] = style[name];
  }
  const text = document.createTextNode(field.value + "\u200b");
  mirror.append(text);
  document.body.append(mirror);
  const range = document.createRange();
  return {
    rect(index: number) {
      const i = Math.min(text.length - 1, Math.max(0,index));
      range.setStart(text,i); range.setEnd(text,i+1);
      const line = range.getBoundingClientRect();
      const box = field.getBoundingClientRect();
      const origin = mirror.getBoundingClientRect();
      return {left:box.left + field.clientLeft + line.left-origin.left-field.scrollLeft,
        top:box.top + field.clientTop + line.top-origin.top-field.scrollTop, height:line.height};
    },
    at(index: number) {
      const i = Math.min(text.length - 1, Math.max(0, index));
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const line = range.getBoundingClientRect();
      return line.top - mirror.getBoundingClientRect().top - ((parseFloat(style.lineHeight) || line.height) - line.height) / 2;
    },
    remove: () => mirror.remove(),
  };
}

export function sourceCaret(field: HTMLTextAreaElement, index:number) {
  const lines = sourceLines(field);
  try { return lines.rect(index); }
  finally { lines.remove(); }
}

export function sourceOffset(field: HTMLTextAreaElement, index: number) {
  const lines = sourceLines(field);
  try { return Math.max(0, lines.at(index)); }
  finally { lines.remove(); }
}

export function withLayout<T>(element: HTMLElement, headings: Heading[], read: (layout: Layout) => T) {
  const height = element.offsetHeight;
  if (element instanceof HTMLTextAreaElement && headings.length) {
    const lines = sourceLines(element);
    try { return read({ height, count: headings.length, at: i => lines.at(headings[i].start) }); }
    finally { lines.remove(); }
  }
  const nodes = element.querySelectorAll("h1,h2,h3,h4,h5,h6");
  const top = element.getBoundingClientRect().top;
  const count = headings.length === nodes.length ? headings.length : 0;
  return read({ height, count, at: i => nodes[i].getBoundingClientRect().top - top });
}

// Native field-sizing when supported, a measured fallback for older browsers.
export function growText(field: HTMLTextAreaElement, _value: string) {
  const scroll = field.closest<HTMLElement>("[data-writing-scroll]");
  if (!scroll || CSS.supports("field-sizing", "content")) return;
  let width = -1;
  const measure = () => {
    width = field.clientWidth;
    const top = scroll.scrollTop;
    field.style.height = "0";
    field.style.height = field.scrollHeight + "px";
    scroll.scrollTop = top;
  };
  const observer = new ResizeObserver(() => { if (width !== field.clientWidth) measure(); });
  observer.observe(field);
  measure();
  return { update: measure, destroy: () => observer.disconnect() };
}
