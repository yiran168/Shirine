import { Editor, Node, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import type { Tool } from "./editor-tools";
import { TextSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { allowedTableAction, validSize, type Size, type TableAction } from "./writing-table";
import sanitizeHtml from "sanitize-html";
import { equivalentMarkdown, looksLikeMarkdown } from "./editor-markdown";
import { specialSyntax } from "./writing-assistant";
import { stableEditorMedia } from "./media-library";

import { audioMarkdown, audioSource, parseAudioLine } from "./audio-embed";

export { equivalentMarkdown };

const AudioClipNode = Node.create({
  name: "audioClip",
  group: "block",
  atom: true,
  addAttributes: () => ({ src: { default: "" }, title: { default: "" } }),
  renderHTML: ({ node }) => {
    const { title, src } = node.attrs;
    return ["figure", { class: "shirine-audio" }, ["figcaption", {}, title],
      ["audio", { controls: "", src: audioSource(src), preload: "none", "aria-label": title }]];
  },
  markdownTokenizer: {
    name: "audioClip", level: "block",
    start: src => src.search(/^:audio-reader\[/m),
    tokenize(source) {
      if (!source.startsWith(":audio-reader[")) return;
      const raw = source.split("\n", 1)[0];
      const clip = parseAudioLine(raw);
      if (clip) return { type: "audioClip", raw, ...clip };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("audioClip", { src: token.src, title: token.title }),
  renderMarkdown: node => audioMarkdown({ title: node.attrs?.title || "", src: node.attrs?.src || "" }),
});

// Validate before ProseMirror mounts a view or inserts a parsed fragment.
// Markdown can contain an image inside a sentence, for example, while our
// editor schema treats an image as a block. Rendering that invalid tree can
// silently split the sentence on the very next keystroke.
export function checkedDocument(editor: Editor, text: string) {
  if (!editor.markdown || text.length >= 200000 || specialSyntax(text)) return null;
  try {
    const json = editor.markdown.parse(text);
    editor.schema.nodeFromJSON(json).check();
    return equivalentMarkdown(text, editor.markdown.serialize(json)) ? json : null;
  } catch { return null; }
}

// Keep this whole module behind an import() in the admin writing surface.
export function createRichEditor(element: HTMLElement, text: string, options: {
  placeholder: string; label: string; update: (source: string) => void;
  refresh: () => void; files: (files: File[]) => void; slash: (e: KeyboardEvent) => boolean;
  pasteSource: (text: string) => void;
}) {
  const editor: Editor = new Editor({
    element: null,
    enableContentCheck: true,
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, defaultProtocol: "https", autolink: false },
        underline: false, trailingNode: false,
      }),
      TableKit.configure({ table: { resizable: false } }),
      AudioClipNode,
      Image.configure({ allowBase64: false, HTMLAttributes: { referrerpolicy: "no-referrer", loading: "lazy" } }),
      Placeholder.configure({ placeholder: options.placeholder }),
      Markdown.configure({ markedOptions: { gfm: true } }),
    ],
    contentType: "markdown", content: "",
    editorProps: {
      attributes: { "aria-label": options.label, role: "textbox", "aria-multiline": "true", spellcheck: "true" },
      handleKeyDown: (_view, e) => !e.isComposing && options.slash(e),
      handlePaste: (_view, e) => {
        const files = [...(e.clipboardData?.files ?? [])];
        const plain = e.clipboardData?.getData("text/plain") ?? "";
        if (files.length && !plain) { options.files(files); return true; }
        if (!plain || editor.isActive("codeBlock") || editor.isActive("code")) return false;
        // Native rich text should keep its formatting. An actual Markdown
        // snippet, including a login block, must survive the clipboard intact.
        const text = stableEditorMedia(plain.replace(/\r\n?/g, "\n"));
        if (plain === text && !looksLikeMarkdown(text)) return false;
        const { from, to } = editor.state.selection;
        if (insertSuggestion(editor, from, to, text)) return true;
        options.pasteSource(text);
        return true;
      },
      handleDrop: (view, e) => {
        const files = [...(e.dataTransfer?.files ?? [])];
        if (!files.length) return false;
        const to = view.posAtCoords({ left: e.clientX, top: e.clientY });
        if (to) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(to.pos))));
        options.files(files);
        return true;
      },
      // Keep copied headings, emphasis, links and tables without arbitrary attributes, frames or embedded data.
      transformPastedHTML: html => sanitizeHtml(stableEditorMedia(html), {
        allowedTags: ["p", "div", "span", "br", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "b", "strong", "em",
          "i", "s", "del", "strike", "code", "pre", "blockquote", "ul", "ol", "li", "a", "img", "table",
          "thead", "tbody", "tr", "th", "td"],
        allowedAttributes: { a: ["href", "title"], img: ["src", "alt", "title"], ol: ["start"] },
        allowedSchemes: ["https", "http", "mailto"],
        allowedSchemesByTag: { img: ["https"] },
        allowProtocolRelative: false,
        exclusiveFilter: (frame: {tag: string; attribs: Record<string,string>}) =>
          frame.tag === "img" && !frame.attribs.src,
      }),
    },
    onUpdate({ editor }) {
      options.update(editor.getMarkdown());
    },
    onTransaction: options.refresh,
  });
  if (text.trim()) {
    const parsed = checkedDocument(editor, text);
    if (!parsed) { editor.destroy(); return undefined; }
    editor.commands.setContent(parsed, { emitUpdate: false });
  }
  editor.mount(element);
  return editor;
}

export function selectedMarkdown(editor: Editor) {
  if (editor.state.selection.empty) return "";
  const slice = editor.state.selection.content().content.toJSON() as JSONContent[];
  return editor.markdown?.serialize({ type: "doc", content: slice }) || "";
}

export function markdownSelection(editor: Editor) {
  const { from, to } = editor.state.selection;
  const marker = "SHIRINE" + crypto.randomUUID().replaceAll("-", "");
  const markedDoc = editor.state.tr.insertText(marker, from, to).doc.toJSON();
  const marked = editor.markdown?.serialize(markedDoc) ?? "";
  const index = marked.indexOf(marker);
  if (index < 0) return null;
  const source = editor.getMarkdown();
  if (from === to) return { source, start: Math.min(index, source.length), end: Math.min(index, source.length) };
  const text = selectedMarkdown(editor);
  const first = source.indexOf(text);
  if (!text || first < 0) return null;
  const matches = [first];
  let cursor = first;
  while ((cursor = source.indexOf(text, cursor + text.length)) !== -1) matches.push(cursor);
  const start = matches.reduce((a, b) => Math.abs(a - index) <= Math.abs(b - index) ? a : b);
  return { source, start, end: start + text.length };
}

/** A one-line suggestion belongs inside the current paragraph. Inserting a
 * full Markdown document here splits the sentence at the replacement. */
export function insertSuggestion(editor: Editor, from: number, to: number, text: string) {
  const { doc } = editor.state;
  if (from < 0 || to < from || to > doc.content.size) return false;
  const start = doc.resolve(from);
  const single = start.parent.isTextblock && start.sameParent(doc.resolve(to));
  const chain = editor.chain().focus();
  if (single && start.parent.type.spec.code) {
    return chain.insertContentAt({ from, to }, { type: "text", text }).run();
  }
  const parsed = checkedDocument(editor, text);
  if (!parsed) return false;
  const blocks = parsed.content;
  if (single && blocks?.length === 1 && blocks[0].type === "paragraph" && blocks[0].content?.length) {
    const inline = blocks[0].content;
    if (inline.length === 1 && inline[0].type === "text" && !inline[0].marks?.length) {
      return chain.insertContentAt({ from, to }, { type: "text", text: inline[0].text }).run();
    }
    return chain.insertContentAt({ from, to }, inline).run();
  }
  return blocks?.length ? chain.insertContentAt({ from, to }, blocks).run() : false;
}

export function insertGrid(editor:Editor, size:Size) {
  if (!validSize(size.rows,size.columns) || editor.isActive("table") || editor.isActive("codeBlock")) return false;
  return editor.chain().focus().setTextSelection(editor.state.selection.to)
    .insertTable({rows:size.rows,cols:size.columns,withHeaderRow:true}).run();
}

export function richCell(editor:Editor) {
  const { $from, $to } = editor.state.selection;
  for (let depth=$from.depth-2;depth>0;depth--) {
    const table = $from.node(depth);
    if (table.type.name !== "table") continue;
    if ($to.depth < depth+2 || !$from.sameParent($to)) return null;
    const row = $from.index(depth), column = $from.index(depth+1);
    if (row>=table.childCount || column>=table.child(row).childCount) return null;
    return { table, at:$from.before(depth),row,column,rows:table.childCount,columns:table.child(row).childCount };
  }
  return null;
}

export function adjustGrid(editor:Editor, action:TableAction) {
  const cell = richCell(editor);
  if (!cell || !allowedTableAction(cell,action)) return false;
  if (action === "removeTable") return editor.chain().focus().deleteTable().run();
  const { table, at, columns } = cell;
  let {row,column} = cell;
  const { schema } = editor.state;
  const grid: (PMNode | null)[][] = [];
  for (let i=0;i<table.childCount;i++) {
    const line = table.child(i);
    if (line.childCount!==columns) return false;
    const cells: PMNode[] = [];
    for (let j=0;j<columns;j++) {
      const node = line.child(j);
      if (node.childCount!==1 || node.attrs.colspan!==1 || node.attrs.rowspan!==1) return false;
      cells.push(node);
    }
    grid.push(cells);
  }
  if (action==="rowBefore" || action==="rowAfter") {
    if (action==="rowAfter") row++;
    grid.splice(row,0,Array(columns).fill(null));
  } else if (action==="deleteRow") {
    grid.splice(row,1);
    row = Math.min(row,grid.length-1);
  } else if (action==="deleteColumn") {
    for (const line of grid) line.splice(column,1);
    column = Math.min(column,columns-2);
  } else {
    if (action==="columnAfter") column++;
    for (const line of grid) line.splice(column,0,null);
  }
  try {
    const rows = grid.map((cells,i) => schema.nodes.tableRow.createChecked(null,cells.map(node => {
      const kind = i===0 ? schema.nodes.tableHeader : schema.nodes.tableCell;
      return kind.createChecked(node?.attrs || null, node?.content || schema.nodes.paragraph.create());
    })));
    const next = schema.nodes.table.createChecked(table.attrs, rows);
    const tr = editor.state.tr.replaceWith(at, at+table.nodeSize, next);
    const pos = at + 4 + rows.slice(0,row).reduce((n,line)=>n+line.nodeSize,0) +
      Array.from({length:column},(_,j)=>rows[row].child(j).nodeSize).reduce((a,b)=>a+b,0);
    tr.setSelection(TextSelection.create(tr.doc,pos));
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
    return true;
  } catch { return false; }
}

export function richCommand(editor: Editor, tool: Tool | "undo" | "redo", href = "") {
  const chain = editor.chain().focus();
  switch (tool) {
    case "bold": return chain.toggleBold().run();
    case "italic": return chain.toggleItalic().run();
    case "strike": return chain.toggleStrike().run();
    case "quote": return chain.toggleBlockquote().run();
    case "list": return chain.toggleBulletList().run();
    case "numbered": return chain.toggleOrderedList().run();
    case "h2": return chain.toggleHeading({ level: 2 }).run();
    case "h3": return chain.toggleHeading({ level: 3 }).run();
    case "code": return chain.toggleCodeBlock().run();
    case "inline": return chain.toggleCode().run();
    case "divider": return chain.setHorizontalRule().run();
    case "link":
      if (!href) return chain.extendMarkRange("link").unsetLink().run();
      if (editor.state.selection.empty && !editor.isActive("link")) {
        return chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
      }
      return chain.extendMarkRange("link").setLink({ href }).run();
    case "table": return insertGrid(editor,{rows:3,columns:3});
    case "undo": return chain.undo().run();
    case "redo": return chain.redo().run();
    default: return false;
  }
}
