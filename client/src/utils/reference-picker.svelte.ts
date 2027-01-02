import type { Editor } from "@tiptap/core";
import type { WorkspaceRequest } from "@services/workspace";
export type ArticleLink = { id: number; slug: string; title: string };
export const permalink = (p: ArticleLink) =>
  "/posts/" + encodeURIComponent(p.slug).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29")) + "/";
export const articleMarkup = (p: ArticleLink) =>
  "[" + p.title.replace(/[\[\]\r\n\\]/g, " ") + "](" + permalink(p) + ")";
export function matchWiki(value: string) {
  const hit = /\[\[([^\[\]\n]{0,90})(\]\]?)?$/.exec(value);
  return hit && { query: hit[1], before: hit[0] };
}
export function referencePicker(request: WorkspaceRequest, exclude: () => number) {
  let rows = $state.raw<ArticleLink[]>([]),
    index = $state(0),
    start = $state(0),
    match = $state(""),
    open = $state(false);
  let timer = 0,
    controller: AbortController | undefined;
  function close() {
    window.clearTimeout(timer);
    controller?.abort();
    rows = [];
    open = false;
  }
  function update(input?: HTMLTextAreaElement, rich?: Editor) {
    close();
    const sel = rich?.state.selection;
    if (sel && (!sel.empty || rich?.isActive("codeBlock") || rich?.isActive("code"))) return;
    if (!sel && (!input || input.selectionStart !== input.selectionEnd)) return;
    const pos = sel?.from ?? input!.selectionStart;
    const typed = sel
      ? sel.$from.parent.textBetween(0, sel.$from.parentOffset, "\n", " ")
      : input!.value.slice(Math.max(0, pos - 95), pos);
    const result = matchWiki(typed);
    if (!result) return;
    const target = (controller = new AbortController());
    match = result.before;
    start = pos - match.length;
    index = 0;
    timer = window.setTimeout(async () => {
      const r = await request<ArticleLink[]>("/admin/library/suggest", {
        method: "POST",
        signal: target.signal,
        body: JSON.stringify({ q: result.query, mode: "title", exclude: exclude() }),
      });
      if (!target.signal.aborted && r.success && r.data?.length) {
        rows = r.data;
        open = true;
      }
    }, 155);
  }
  function key(e: KeyboardEvent, apply: (p: ArticleLink) => void) {
    if (e.isComposing) return false;
    if (e.key === "Escape") {
      const was = open;
      close();
      return was;
    }
    if (!open) return false;
    if (e.key === "Enter" || e.key === "Tab") {
      apply(rows[index]);
      return true;
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      index = (index + rows.length + (e.key === "ArrowUp" ? -1 : 1)) % rows.length;
      return true;
    }
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) close();
    return false;
  }
  return {
    get open() {
      return open;
    },
    get start() {
      return start;
    },
    get rows() {
      return rows;
    },
    get index() {
      return index;
    },
    get match() {
      return match;
    },
    close,
    update,
    key,
  };
}
