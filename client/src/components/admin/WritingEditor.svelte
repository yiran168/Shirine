<script module lang="ts">
  import { adminPanel } from "@utils/admin-panel.svelte";
  const visualEditor = adminPanel("rich-editor", () => import("@utils/rich-editor"));
</script>

<script lang="ts">
  import { onMount, onDestroy, tick, untrack } from "svelte";
  import "./writing-page.css";
  import { growText, readingOffset, readingPoint, sourceOffset, withLayout, type ReadingPoint } from "@utils/writing-position";
  import type { Editor, JSONContent } from "@tiptap/core";
  import Icon from "./workspace-icons";
  import MarkdownContent from "@components/molecules/MarkdownContent.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { memberContent, hasMemberContent, publicSelection } from "../../../../shared/member-content";
  import { formatSelection, tools, type Tool } from "@utils/editor-tools";
  import { editorStats, markdownTables } from "@utils/editor-markdown";
  import { allowedTableAction, editMarkdownTable, insertMarkdownTable, locateTable, tableActions, type Cell, type TableAction, type Size } from "@utils/writing-table";
  import SelectionBar from "./SelectionBar.svelte";
  import TableSize from "./TableSize.svelte";
  import { videoDirective, videoFromInput } from "@utils/video-directive";
  import { stableEditorMedia } from "@utils/media-library";
  import { specialSyntax, type Surface, type Suggestion, type Task, type TopicFields } from "@utils/writing-assistant";
  import StoragePicker from "./StoragePicker.svelte";
  import { audioMarkdown, type AudioClip } from "@utils/audio-embed";
  import ImageLibrary from "./ImageLibrary.svelte";
  import FindTools from "./FindTools.svelte";
  import { browserStorage } from "@utils/browser-storage";
  import { findToolsText } from "@i18n/findText";
  import WritingAssistant from "./WritingAssistant.svelte";

  let {
    lang, surface, postId=0, content = $bindable(), mediaStorage = $bindable(), changeMediaStorage,
    upload, onattach, onvideo, oncommit, title = "", privatePost = false, onmetadata, metadataKey = "", undoMetadata,
    onfocusmode, focusMode = false, busy = false, id, placeholder,
  }: {
    postId?:number; lang: string; surface: Exclude<Surface, "comment">; content: string; mediaStorage: string;
    changeMediaStorage: () => void;
    upload: (files: File[], destination: string) => Promise<string[]>;
    onattach?: (urls: string[]) => void;
    onvideo?: (url: string) => void;
    oncommit?: () => void;
    title?: string; privatePost?: boolean; onmetadata?: (value: Partial<TopicFields>) => void;
    metadataKey?: string; undoMetadata?: () => void;
    onfocusmode?: () => void; focusMode?: boolean; busy?: boolean;
    id: string; placeholder?: string;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.writing);
  const cp = $derived(ui.composer);
  const compact = $derived(surface === "moment");
  const hint = $derived(placeholder ?? (compact ? cp.moment : cp.shortcut));
  let stats = $state.raw<ReturnType<typeof editorStats>>({ chars: 0, minutes: 1, headings: [] });
  const headings = $derived(stats.headings);
  const findLabels=$derived(findToolsText(lang));
  const goalKey=$derived("shirine:writing-goal:"+surface);
  let goal=$state(0),finding=$state(false),initialQuery=$state("");
  let findTools=$state<FindTools>();
  onMount(()=>{goal=Math.min(1000000,Math.max(0,Number(browserStorage.getItem(goalKey))||0));});
  function setGoal(value:number) {
    goal=value;
    browserStorage.setItem(goalKey,String(value));
  }
  function openFind() {
    if (finding) { findTools?.focus();return; }
    const selected=isVisual && rich ? rich.state.doc.textBetween(rich.state.selection.from,rich.state.selection.to,"\n")
      :input?.value.slice(input.selectionStart,input.selectionEnd);
    initialQuery=selected && selected.length<=1024 && !selected.includes("\n") ? selected : "";
    slash=linkPanel=videoPanel=false;
    finding=true;
  }
  function findShortcut(event:KeyboardEvent) {
    if ((event.ctrlKey||event.metaKey) && !event.altKey && !event.isComposing && event.key.toLowerCase()==="f") {
      event.preventDefault();openFind();return true;
    }
    if (event.key==="Escape" && finding && !slash && !linkPanel) {
      event.preventDefault();event.stopPropagation();finding=false;return true;
    }
    return false;
  }
  async function moveToMatch(start:number,end:number,text?:string) {
    if (mode!=="source" && mode!=="split") setMode("source");
    if (text!==undefined) {
      if (busy || sending) return;
      snapshot(content);typing=false;content=text;
    }
    await select(start,end);
    if (!input) return;
    const y=sourceOffset(input,start);
    if (scrollRoot) {
      scrollRoot.scrollTop+=input.getBoundingClientRect().top+y-toolbarBottom()-12;
      userScroll=scrollRoot.scrollTop;
    } else input.scrollTop=Math.max(0,y-24);
  }
  $effect(() => {
    const source = content;
    const timer = setTimeout(() => { stats = editorStats(source); }, 180);
    return () => clearTimeout(timer);
  });
  let preserveSource = $state.raw<string | null>(null);
  const allowedRich = $derived(content !== preserveSource && content.length < 200000 && !specialSyntax(content));
  const toolIcons: Record<Tool, string> = {
    h2: "material-symbols:format-h2-rounded", h3: "material-symbols:format-h3-rounded",
    bold: "material-symbols:format-bold-rounded", italic: "material-symbols:format-italic-rounded",
    strike: "material-symbols:format-strikethrough-rounded", quote: "material-symbols:format-quote-rounded",
    list: "material-symbols:format-list-bulleted-rounded", numbered: "material-symbols:format-list-numbered-rounded",
    link: "material-symbols:add-link-rounded", inline: "material-symbols:code-rounded", code: "material-symbols:code-blocks-rounded",
    table: "material-symbols:table-chart-outline-rounded", divider: "material-symbols:horizontal-rule-rounded",
    video: "material-symbols:smart-display-outline-rounded", formula: "material-symbols:functions-rounded",
    login: "material-symbols:lock-outline-rounded",
  };
  const available = $derived(tools.filter(key => key !== "login" || surface === "post" || surface === "moment"));
  const hotkeys: Partial<Record<Tool, string>> = { bold: "Ctrl+B", italic: "Ctrl+I", link: "Ctrl+K" };
  type Mode = "visual" | "source" | "split" | "preview";
  const modes = ["visual", "source", "split", "preview"] as const;
  let mode = $state<Mode>(untrack(() => allowedRich ? "visual" : "source"));
  let host = $state<HTMLDivElement>()!;
  let input = $state<HTMLTextAreaElement>();
  let previewPane = $state<HTMLDivElement>();
  let follow = $state(true);
  let skipOffset = -1;
  let rich = $state.raw<Editor>();
  let engine = $state.raw<typeof import("@utils/rich-editor")>();
  let fault = $state("");
  let mounts = $state(0);
  let library = $state(false);
  let materials=$state(false);
  import {workspace} from "./workspace-context";
  import {referencePicker,articleMarkup,permalink,type ArticleLink} from "@utils/reference-picker.svelte";
  import {normalizePermissionLang} from "@i18n/permission";
  import {canManage} from "../../../../shared/workspace-access";
  import {authStore} from "../../stores/auth";
  const {request:lookup}=workspace();
  let thinking=$state(false),reason=$state("");
  async function linkAdvice(){
    const draft=content;
    if(!canManage(authStore.user)||thinking||privatePost||hasMemberContent(draft)||!suggestions.length)return;
    if(!confirm("将标题、末尾至多 450 字和推荐的公开文章节选发送给已配置的模型？会计入本月用量。"))return;
    thinking=true;reason="";
    try{
      const result=await lookup<{sources:ArticleLink[];content:string}>("/admin/studio/generate",{method:"PUT",body:JSON.stringify({
        task:"links",language:normalizePermissionLang(lang),question:(title+" "+draft.slice(-450)).trim(),sources:suggestions.map(s=>s.id)
      })});
      if(draft!==content||privatePost||!suggestLinks)return;
      if(result.success&&result.data){suggestions=result.data.sources;reason=result.data.content}
      else reason=result.error||"请检查模型配置和公开来源";
    }finally{thinking=false}
  }
  const wiki=referencePicker(lookup,()=>postId);
  const linkText=$derived({zh_CN:["插入文章引用","推荐内链","暂无匹配文章"],zh_TW:["插入文章引用","推薦內鏈","暫無匹配文章"],en:["Link to article","Related links","No related articles"],ja:["記事を参照","関連記事","候補なし"]}[normalizePermissionLang(lang)]);
  let suggestLinks=$state(false),suggestions=$state.raw<ArticleLink[]>([]),fetching=$state(false);
  $effect(()=>{
    if(!suggestLinks)return;
    const q=(title+" "+(privatePost||hasMemberContent(content)?"":content.slice(-450))).trim().slice(0,590);
    const exclude=postId;
    reason="";suggestions=[];fetching=!!q;if(!q)return;
    const ac=new AbortController();
    const timeout=setTimeout(async()=>{
      const r=await lookup<ArticleLink[]>("/admin/library/suggest",{method:"POST",body:JSON.stringify({q,exclude}),signal:ac.signal});
      if(!ac.signal.aborted){fetching=false;suggestions=r.success?r.data||[]:[];}
    },650);
    return ()=>{ac.abort();clearTimeout(timeout)};
  });
  function applyRef(p:ArticleLink,typed=true){
    if(busy||sending)return;
    const match=typed?wiki.match:"";wiki.close();
    if(rich&&isVisual){
      const end=rich.state.selection.from,start=end-match.length;
      if(start<1||rich.state.doc.textBetween(start,end)!==match)return;
      rich.chain().focus().insertContentAt({from:start,to:end},{type:"text",text:p.title,marks:[{type:"link",attrs:{href:permalink(p)}}]}).run();
    }else if(input){
      const end=input.selectionStart,start=end-match.length;
      if(start<0||content.slice(start,end)!==match)return;
      const link=articleMarkup(p);
      snapshot(content);content=content.slice(0,start)+link+content.slice(end);
      void select(start+link.length);
    }
  }
  onDestroy(()=>{if(typeof window!=="undefined")wiki.close()});
  function pasteMaterial(text:string){
    materials=false;
    if(rich&&isVisual){pasteInSource(text);return}
    const start=input?.selectionStart??content.length,end=input?.selectionEnd??start;
    snapshot(content);content=content.slice(0,start)+text+content.slice(end);
    void select(start+text.length);
  }
  let slash = $state(false);
  let slashStart = 0;
  let slashQuery = $state("");
  const commands = $derived(available.filter(k => (tr[k] + " " + k).toLowerCase().includes(slashQuery.toLowerCase())));
  let slashIndex = $state(0);
  let expanded = $state(false);
  let more = $state(false);
  let linkPanel = $state(false);
  let videoPanel = $state(false);
  let href = $state("");
  let preview = $state("");
  let selectionLength = $state(0);
  let sending = $state(false);
  let stopped = false;
  let lastRich = "";
  let visualStart = "";
  let timer: ReturnType<typeof setTimeout>;
  let history = $state.raw<string[]>([]);
  let future = $state.raw<string[]>([]);
  let previousAI = $state.raw<{ before: string; after: string; metadata: string; updateMeta: boolean }>();
  type AIContext = { source: string; original: string; start: number; end: number; selected: boolean; task?: Task; metadata: string };
  let ai = $state.raw<AIContext>();
  const isVisual = $derived(mode === "visual");
  let gridOpen = $state(false);
  let selectionTools = $state(false);
  let cursor = $state(-1);
  let sourceLink: {start:number;end:number;original:string}|undefined;
  const linesWithTables = $derived.by(() => !isVisual && content.includes("|") ? markdownTables(content) : []);
  const currentCell: Cell | null = $derived.by(() => {
    if (mode === "preview") return null;
    if (isVisual) {
      mounts;
      return rich && !rich.isDestroyed ? engine?.richCell(rich) || null : null;
    }
    return cursor >= 0 && linesWithTables.length ? locateTable(content,cursor,linesWithTables) : null;
  });
  function trackSource() {
    if (!input) return;
    selectionLength = input.selectionEnd-input.selectionStart;
    cursor = input.selectionStart === input.selectionEnd ? input.selectionStart : -1;
  }
  function toggleSelectionTools() {
    selectionTools = !selectionTools;
    try { localStorage.setItem("shirine-selection-tools",selectionTools?"on":"off"); } catch {}
  }
  onMount(() => {
    let option: string | null = null;
    try { option = localStorage.getItem("shirine-selection-tools"); } catch {}
    selectionTools = option ? option === "on" : matchMedia("(pointer:fine) and (min-width:701px)").matches;
  });

  async function insertGrid(size:Size) {
    gridOpen = false;
    await tick();
    if (isVisual && rich) {
      if (!engine?.insertGrid(rich,size)) fault = cp.tableHelp;
    } else if (input) {
      const result = insertMarkdownTable(content,input.selectionEnd,size);
      if (!result) return;
      snapshot(content);
      content = result.text;
      await select(result.caret);
    }
  }
  async function tableChange(action: TableAction) {
    if (!currentCell || !allowedTableAction(currentCell,action)) return;
    if ((action.startsWith("delete") || action === "removeTable") && !confirm(cp.gridConfirm)) return;
    fault = "";
    if (isVisual && rich) {
      if (!engine?.adjustGrid(rich,action)) fault = cp.tableHelp;
    } else if (input) {
      const result = editMarkdownTable(content,input.selectionStart,action);
      if (!result) { fault=cp.tableHelp; return; }
      snapshot(content);
      content = result.text;
      await select(result.caret);
    }
  }
  const canUndo = $derived.by(() => { mounts; return isVisual ? rich?.can().undo() || history.length : history.length; });
  const canRedo = $derived.by(() => { mounts; return isVisual ? rich?.can().redo() || future.length : future.length; });

  function isActive(key: Tool) {
    if (!mounts || !isVisual || !rich) return false;
    if (key === "h2" || key === "h3") return rich.isActive("heading", { level: key === "h2" ? 2 : 3 });
    const names: Partial<Record<Tool, string>> = { list: "bulletList", numbered: "orderedList", quote: "blockquote", code: "codeBlock", inline: "code" };
    return rich.isActive(names[key] || key);
  }
  $effect(() => {
    if (!isVisual) return;
    let disposed = false;
    let refreshQueued = false;
    void Promise.resolve(visualEditor.open()).then(module => {
      if (disposed) return;
      engine = module;
      visualStart = lastRich = content;
      rich = module.createRichEditor(host, content, {
        placeholder: hint, label: tr.body,
        update: text => {
          lastRich = text;
          content = text;
          if (slash) syncSlash();else if(!disposed)wiki.update(undefined,rich);
          if (hasMemberContent(text)) mode = "source";
        },
        refresh: () => {
          // A blur transaction can be dispatched while Svelte removes the
          // editor DOM. Don't mutate reactive state during that teardown.
          if (disposed || refreshQueued) return;
          refreshQueued = true;
          queueMicrotask(() => {
            refreshQueued = false;
            if (disposed || !isVisual || !rich || rich.isDestroyed) return;
            mounts++;
            selectionLength = rich.state.selection.to - rich.state.selection.from;
          });
        },
        pasteSource: pasteInSource,
        files: files => !compact && files.length === 1 && /\.(?:md|markdown|txt)$/i.test(files[0].name) ? void importText(files[0]) : void accept(files),
        slash: e => {
          if (wiki.key(e,applyRef)||slash && shortcut(e)) return true;
          if (findShortcut(e) || commitFromBody(e)) return true;
          if (e.key === "/" && rich?.state.selection.empty && rich.state.selection.$from.parent.isTextblock &&
            !rich.state.selection.$from.parent.textContent && !rich.isActive("codeBlock")) {
            startSlash(rich.state.selection.from); return false;
          }
          if (rich && (e.ctrlKey || e.metaKey) && !e.altKey && ["z","y"].includes(e.key.toLowerCase())) {
            const redo = e.shiftKey || e.key.toLowerCase() === "y";
            if (redo ? !rich.can().redo() && future.length : !rich.can().undo() && history.length) {
              undo(redo); return true;
            }
          }
          if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) { showLink(); return true; }
          return false;
        },
      });
      if (!rich || !module.equivalentMarkdown(content, rich.getMarkdown())) {
        preserveSource = content;
        mode = "source";
      }
      mounts++;
      void tick().then(restorePosition);
    }).catch(() => {
      if (!disposed) { mode = "source"; fault = cp.failed; void tick().then(restorePosition); }
    });
    return () => {
      disposed = true;
      const instance = untrack(() => rich);
      rich = undefined;
      instance?.destroy();
    };
  });
  $effect(() => {
    const text = content;
    if (isVisual && rich && lastRich !== text) {
      slash = false;
      if (!allowedRich) { mode = "source"; return; }
      lastRich = text;
      try {
        const parsed = text.trim() ? engine?.checkedDocument(rich, text) : null;
        if (!text.trim()) rich.commands.clearContent(false);
        else if (!parsed || !rich.commands.setContent(parsed, { emitUpdate: false }) ||
          !engine?.equivalentMarkdown(text, rich.getMarkdown())) {
          preserveSource = text; mode = "source";
        }
      }
      catch { mode = "source"; fault = cp.failed; }
    }
  });
  $effect(() => {
    if (mode !== "split" && mode !== "preview") return;
    const text = content;
    const update = () => preview = surface === "post" || surface === "moment" ? memberContent(text, true) : text;
    if (mode === "preview") update();
    else {
      const wait = setTimeout(update, 160);
      return () => clearTimeout(wait);
    }
  });
  onDestroy(() => { stopped = true; clearTimeout(timer); });
  function setMode(next: Mode) {
    if (next === mode || (next === "visual" && !allowedRich)) return;
    rememberPosition();
    if (input) sourceSelection = { text: content, start: input.selectionStart, end: input.selectionEnd };
    else if (next === "source" || next === "split") void tick().then(() => {
      if (input && sourceSelection?.text === content) input.setSelectionRange(sourceSelection.start, sourceSelection.end);
    });
    if (isVisual && next !== mode && rich && content !== visualStart) snapshot(visualStart);
    fault = ""; mode = next; slash = linkPanel = videoPanel = false; selectionLength = 0;
    skipOffset = targetSection = -1;
    typing = false;
  }
  function snapshot(text: string) {
    if (text === history[history.length - 1]) return;
    history = [...history.slice(-Math.max(1, Math.min(39, Math.floor(1_500_000 / (1 + text.length))))), text];
    if (history.length > 40) history = history.slice(-40);
    future = [];
  }
  let typing = false;
  function beforeInput(event: InputEvent) {
    if (!typing || event.inputType === "insertFromPaste") snapshot(content);
    typing = true;
    clearTimeout(timer);
    timer = setTimeout(() => typing = false, 600);
  }
  function undo(redo = false) {
    if (isVisual && rich && (redo ? rich.can().redo() : rich.can().undo())) {
      return engine?.richCommand(rich, redo ? "redo" : "undo");
    }
    const stack = redo ? future : history;
    if (!stack.length) return;
    const next = stack.at(-1)!;
    if (isVisual) mode = "source";
    if (redo) { history = [...history, content]; future = future.slice(0, -1); }
    else { future = [...future, content]; history = history.slice(0, -1); }
    typing = false;
    content = next;
    input?.focus();
  }
  async function select(start: number, end = start) {
    await tick();
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(start, end);
    selectionLength = end - start;
    cursor = start === end ? start : -1;
  }
  function showLink(video = false) {
    sourceLink = !isVisual && input && !video ? { original:content,start:input.selectionStart,end:input.selectionEnd } : undefined;
    videoPanel = video;
    fault = "";
    href = video ? "" : rich?.getAttributes("link")?.href || "https://";
    slash = false;
    linkPanel = true;
    void tick().then(() => document.getElementById(id + "-url")?.focus());
  }
  async function link() {
    const value = href.trim();
    if (videoPanel) {
      const video = videoFromInput(value);
      if (!video) { fault = tr.badVideo; return; }
      await format("video", videoDirective(video));
      return;
    }
    if (value && (!/^(?:https?:\/\/[^/]+|mailto:.+|\/(?!\/)|#)/i.test(value) || /[\s\\<>"\x00-\x1f]/.test(value))) {
      fault = tr.badLink; return;
    }
    if (rich) engine?.richCommand(rich, "link", stableEditorMedia(value));
    else if (sourceLink) {
      if (!value) { fault = tr.badLink; return; }
      const {start,end,original}=sourceLink;
      if (original !== content) { fault = ui.assistant.changed; return; }
      const label = content.slice(start,end);
      if (/[\r\n\[\]]/.test(label)) { fault = tr.unsafe; return; }
      const target = stableEditorMedia(value).replaceAll("(", "%28").replaceAll(")", "%29");
      const added = "[" + (label || target) + "](" + target + ")";
      snapshot(content);
      content = content.slice(0,start) + added + content.slice(end);
      void select(start+added.length);
      sourceLink = undefined;
    }
    fault = "";
    linkPanel = false;
  }
  function pasteInSource(text: string) {
    if (!rich || !engine) return;
    const range = engine.markdownSelection(rich);
    if (!range) { setMode("source"); fault = tr.unsafe; return; }
    setMode("source");
    snapshot(content);
    const insert = specialSyntax(text) && range.source ? "\n\n" + text + "\n\n" : text;
    content = range.source.slice(0, range.start) + insert + range.source.slice(range.end);
    void select(range.start + insert.length);
  }
  async function format(key: Tool, directive = "") {
    slash = linkPanel = false;
    fault = "";
    if (key === "table") {
      if (currentCell || rich?.isActive("table")) { fault = cp.tableHelp; return; }
      gridOpen = true;
      return;
    }
    if (key === "video" && !directive) return showLink(true);
    let start = input?.selectionStart ?? content.length;
    let end = input?.selectionEnd ?? start;
    let original = content;
    if (isVisual && rich && engine) {
      if (key === "link") return showLink();
      if (key !== "login" && key !== "video" && key !== "formula") { engine.richCommand(rich, key); return; }
      const selection = engine.markdownSelection(rich);
      if (!selection) { setMode("source"); fault = tr.unsafe; return; }
      ({ start, end, source: original } = selection);
      setMode("source");
    }
    if (key === "video") start = end;
    const formatted = formatSelection(original, start, end, key, directive || (key === "login" ? tr.member : "…"));
    if (!formatted) { fault = tr.unsafe; return; }
    snapshot(content);
    content = formatted.content;
    if (key === "video") await select(formatted.end + 2);
    else await select(formatted.start, formatted.end);
  }
  function startSlash(start: number) {
    slashStart = start;
    slashQuery = "";
    slashIndex = 0;
    slash = true;
  }
  function syncSlash() {
    if (!slash) return;
    let typed = "";
    if (rich) {
      const { from, empty } = rich.state.selection;
      if (from > slashStart && empty) typed = rich.state.doc.textBetween(slashStart, from, "\n");
    } else if (input) typed = input.value.slice(slashStart, input.selectionStart);
    slashQuery = typed.slice(1);
    slashIndex = 0;
    if (!typed.startsWith("/") || !commands.length || /\s/.test(slashQuery)) slash = false;
  }
  function runCommand(key: Tool) {
    if (!slash) return;
    slash = false;
    const end = slashStart + slashQuery.length + 1;
    if (rich) {
      if (rich.state.doc.textBetween(slashStart, end) !== "/" + slashQuery) return;
      rich.commands.deleteRange({ from: slashStart, to: end });
    } else if (input) {
      if (content.slice(slashStart, end) !== "/" + slashQuery) return;
      content = input.value = content.slice(0, slashStart) + content.slice(end);
      input.setSelectionRange(slashStart, slashStart);
    }
    void format(key);
  }
  function shortcut(e: KeyboardEvent) {
    if (e.isComposing) return false;
    if (e.key === "Escape") { slash = false; return true; }
    if (e.key === "Enter" && commands[slashIndex]) { runCommand(commands[slashIndex]); return true; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      slashIndex = (slashIndex + commands.length + (e.key === "ArrowDown" ? 1 : -1)) % commands.length;
      document.getElementById(id + "-option-" + slashIndex)?.scrollIntoView({ block: "nearest" });
      return true;
    }
    if (e.ctrlKey || e.metaKey || ["Tab", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) slash = false;
    return false;
  }
  // Only the two body editors may submit a moment. Leave captions, links,
  // metadata and dialogs alone. Handle this before rich-text hard breaks.
  function commitFromBody(e: KeyboardEvent) {
    if (!oncommit || e.defaultPrevented || e.isComposing || e.key !== "Enter" ||
        !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
    if (!busy && !sending && !e.repeat && content.trim()) oncommit();
    return true;
  }
  function keyboard(e: KeyboardEvent) {
    if (!input || e.isComposing) return;
    if (wiki.key(e,applyRef)||(slash && shortcut(e)) || findShortcut(e) || commitFromBody(e)) { e.preventDefault(); return; }
    if (e.key === "/" && input.selectionStart === input.selectionEnd &&
      !content.slice(0, input.selectionStart).split("\n").at(-1)?.trim()) {
      startSlash(input.selectionStart); return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "z" || key === "y") { e.preventDefault(); undo(key === "y" || e.shiftKey); return; }
    const command = ({ b: "bold", i: "italic", k: "link" } as const)[key as "b" | "i" | "k"];
    if (command) { e.preventDefault(); void format(command); }
  }
  const continuous = $derived(surface !== "page");
  let canvas = $state<HTMLDivElement>()!;
  let toolbar = $state<HTMLDivElement>()!;
  let scrollRoot: HTMLElement | null = null;
  let targetSection = -1;
  let userScroll = -1;

  let pendingPoint: ReadingPoint | undefined;
  let sourceSelection: { text: string; start: number; end: number } | undefined;
  let menu = $state<HTMLDivElement>();
  function currentBody() {
    return mode === "preview" ? previewPane : isVisual ? host : input;
  }
  // Record only on an explicit layout change. Ordinary typing, searching
  // and scrolling must never wait for a Markdown parse or DOM measurement.
  export function rememberPosition() {
    if (!scrollRoot || stopped) return;
    const element = currentBody();
    if (!element || pendingPoint) return;
    const offset = toolbarBottom() - element.getBoundingClientRect().top;
    if (offset < -4 || !scrollRoot.scrollTop) return;
    pendingPoint = withLayout(element, headings, layout => readingPoint(layout, offset));
    void tick().then(restorePosition);
  }
  function restorePosition() {
    if (!pendingPoint || stopped || !scrollRoot) return;
    const element = currentBody();
    if (!element || (isVisual && !rich) || (mode === "preview" && element.querySelector("[role=status]"))) return;
    const point = pendingPoint;
    pendingPoint = undefined;
    const y = withLayout(element, headings, layout => readingOffset(layout, point));
    scrollRoot.scrollTop += element.getBoundingClientRect().top + y - toolbarBottom();
    if (mode === "split" && point.index >= 0 && point.fraction < .01) {
      targetSection = point.index;
      userScroll = scrollRoot.scrollTop;
    }
    scrollPreview();
  }
  export function focusBody() {
    if (mode === "preview") setMode("source");
    void tick().then(() => {
      if (isVisual) rich?.commands.focus("start");
      else if (input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(0, 0);
        const delta = toolbarBottom() - input.getBoundingClientRect().top;
        if (scrollRoot && delta > 0) scrollRoot.scrollTop -= delta;
      }
    });
  }

  function positionCommands() {
    if (!scrollRoot || !menu || !(slash||wiki.open)) return;
    const bounds = canvas.getBoundingClientRect();
    const top = Math.max(bounds.top, toolbarBottom());
    const lowerEdge = scrollRoot.getBoundingClientRect().bottom;
    const phonePreview = mode === "split" && matchMedia("(max-width: 760px)").matches ? previewPane : null;
    const bottom = (phonePreview ? Math.min(lowerEdge, phonePreview.getBoundingClientRect().top) : lowerEdge) - 6;
    const anchor = rich?.view.coordsAtPos(rich.state.selection.from);
    const cursor = anchor?.top ?? (input ? input.getBoundingClientRect().top + sourceOffset(input, wiki.open?wiki.start:slashStart) : top);
    const after = (anchor?.bottom ?? cursor + 31) + 5;
    const available = Math.max(cursor - top - 5, bottom - after);
    menu.style.maxHeight = Math.min(272, Math.max(44, bottom - top), Math.max(84, available)) + "px";
    const h = menu.offsetHeight;
    const y = after + h <= bottom ? after : cursor - 5 - h;
    const x = anchor?.left ?? input?.getBoundingClientRect().left ?? bounds.left;
    menu.style.top = Math.max(top, Math.min(y, bottom - h)) - bounds.top + "px";
    menu.style.left = Math.min(Math.max(0, x - bounds.left), Math.max(0, canvas.clientWidth - menu.offsetWidth)) + "px";
  }
  $effect(() => {
    if (!continuous || !(slash||wiki.open)) return;
    void slashQuery;
    const frame = requestAnimationFrame(positionCommands);
    return () => cancelAnimationFrame(frame);
  });

  function toolbarBottom() {
    if (!scrollRoot) return 0;
    const rootTop = scrollRoot.getBoundingClientRect().top;
    const height = getComputedStyle(toolbar).position === "sticky" ? toolbar.offsetHeight : 0;
    return rootTop + height + 12;
  }
  function bodyTop() {
    if (!scrollRoot) return 0;
    return scrollRoot.scrollTop + canvas.getBoundingClientRect().top - toolbarBottom();
  }
  function scrollPage() {
    if (slash||wiki.open) positionCommands();
    if (scrollRoot && Math.abs(scrollRoot.scrollTop - userScroll) > 1) targetSection = -1;
    scrollPreview();
  }
  onMount(() => {
    if (!continuous) return;
    const scroller = canvas.closest<HTMLElement>("[data-writing-scroll]");
    if (!scroller) return;
    scrollRoot = scroller;
    let frame = 0;
    const measure = () => {
      const h = getComputedStyle(toolbar).position === "sticky" ? toolbar.offsetHeight : 0;
      scroller.style.setProperty("--tools-h", h + "px");
      scroller.style.setProperty("--workspace-h", scroller.clientHeight + "px");
      if (slash||wiki.open) positionCommands();
      scrollPreview();
    };
    const resize = new ResizeObserver(measure);
    resize.observe(scroller);
    resize.observe(toolbar);
    resize.observe(canvas);
    const update = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; scrollPage(); });
    };
    scroller.addEventListener("scroll", update, { passive: true });
    measure();
    return () => {
      resize.disconnect();
      scroller.removeEventListener("scroll", update);
      cancelAnimationFrame(frame);
      scrollRoot = null;
    };
  });
  function scrollPreview() {
    if (mode !== "split" || !input || !previewPane || !follow) return;
    if (scrollRoot) {
      if (targetSection >= 0) { jumpInPreview(targetSection); return; }
      const offset = scrollRoot.scrollTop - bodyTop();
      const room = Math.max(1, scrollRoot.clientHeight - (toolbarBottom() - scrollRoot.getBoundingClientRect().top)
        - (matchMedia("(max-width: 760px)").matches ? previewPane.offsetHeight : 0));
      const distance = Math.max(1, input.offsetHeight - room);
      previewPane.scrollTop = Math.max(0, Math.min(1, offset / distance)) * (previewPane.scrollHeight - previewPane.clientHeight);
      return;
    }
    const skip = Math.abs(input.scrollTop - skipOffset) < 1;
    skipOffset = -1;
    if (skip) return;
    const distance = input.scrollHeight - input.clientHeight;
    if (distance > 0) previewPane.scrollTop = input.scrollTop / distance * (previewPane.scrollHeight - previewPane.clientHeight);
  }

  function jumpInPreview(index: number) {
    const node = previewPane?.querySelectorAll<HTMLElement>("h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]")[index];
    if (!node || !previewPane) return;
    if (mode === "preview" && scrollRoot) {
      scrollRoot.scrollTop += node.getBoundingClientRect().top - toolbarBottom();
    } else {
      previewPane.scrollTop += node.getBoundingClientRect().top - previewPane.getBoundingClientRect().top - 14;
    }
  }
  async function goTo(index: number) {
    const heading = headings[index];
    if (!heading) return;
    if (continuous && matchMedia("(max-width: 760px)").matches) { expanded = false; await tick(); }
    if (mode === "preview") return jumpInPreview(index);
    if (rich && isVisual) {
      const node = host.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")[index];
      if (node) {
        rich.commands.setTextSelection(rich.view.posAtDOM(node, 0));
        rich.commands.focus(undefined, { scrollIntoView: false });
        if (scrollRoot) scrollRoot.scrollTop += node.getBoundingClientRect().top - toolbarBottom();
        else node.scrollIntoView({ block: "center" });
      }
    } else {
      await select(heading.start);
      if (!input) return;
      const height = sourceOffset(input, heading.start);
      if (scrollRoot) {
        scrollRoot.scrollTop += input.getBoundingClientRect().top + height - toolbarBottom();
        targetSection = index;
        userScroll = scrollRoot.scrollTop;
      } else {
        input.scrollTop = Math.max(0, height - 24);
        skipOffset = input.scrollTop;
      }
      if (mode === "split") jumpInPreview(index);
    }
  }
  export async function accept(files: File[]) {
    if (sending || busy || !files.length) return;
    if (files.length > 8 || files.some(f => !/^image\/(png|jpeg|gif|webp|avif)$/.test(f.type))) {
      fault = tr.invalid; return;
    }
    const before = content;
    const selectedMode = mode;
    const at = rich?.state.selection.to ?? input?.selectionEnd ?? before.length;
    sending = true; fault = "";
    try {
      const urls = await upload(files, mediaStorage);
      if (!urls.length || stopped) return;
      if (!onattach && (before !== content || selectedMode !== mode)) { fault = tr.stale; return; }
      await insertImages(urls, at);
    } catch (e) { fault = e instanceof Error ? e.message : tr.error; }
    finally { sending = false; }
  }
  async function insertAudio(clips: AudioClip[]) {
    if (!clips.length) return;
    if (rich) {
      const at = rich.state.selection.to;
      const blocks: JSONContent[] = clips.map(attrs => ({ type: "audioClip", attrs: { ...attrs } }));
      if (at >= rich.state.doc.content.size - 1) blocks.push({ type: "paragraph" });
      rich.chain().focus().insertContentAt(at, blocks).run();
      return;
    }
    const at = input?.selectionEnd ?? content.length;
    const block = (at ? "\n\n" : "") + clips.map(audioMarkdown).join("\n\n") + "\n\n";
    snapshot(content);
    content = content.slice(0, at) + block + content.slice(at);
    await select(at + block.length);
  }
  async function insertImages(urls: string[], at = rich?.state.selection.to ?? input?.selectionEnd ?? content.length) {
    if (onattach) return onattach(urls);
    if (rich) {
      rich.chain().focus().insertContentAt(at, urls.map(src => ({ type: "image", attrs: { src, alt: tr.image } }))).run();
    } else {
      const image = "\n" + urls.map(url => "![" + tr.image + "](" + url + ")").join("\n") + "\n";
      snapshot(content);
      content = content.slice(0, at) + image + content.slice(at);
      await select(at + image.length);
    }
  }
  export async function importText(file: File) {
    if (!file || busy || sending) return;
    const before = content;
    try {
      if (!/\.(?:md|markdown|txt)$/i.test(file.name) || !file.size || file.size > 1_000_000) throw new Error();
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()).replace(/\r\n?/g, "\n");
      if (!text.trim() || text.includes("\0")) throw new Error();
      if (stopped || busy || content !== before) { fault = tr.stale; return; }
      if (before && !confirm(ui.library.replace)) return;
      setMode("source");
      snapshot(before);
      content = stableEditorMedia(text);
      await select(0);
    } catch { fault = ui.library.invalidFile; }
  }
  function receive(e: ClipboardEvent | DragEvent) {
    const transfer = "clipboardData" in e ? e.clipboardData : e.dataTransfer;
    if (input && "clipboardData" in e) {
      const plain = transfer?.getData("text/plain") || "";
      const clean = stableEditorMedia(plain);
      if (plain !== clean) {
        e.preventDefault();
        snapshot(content);
        const at = input.selectionStart;
        content = content.slice(0, at) + clean + content.slice(input.selectionEnd);
        void select(at + clean.length);
        return;
      }
    }
    if (!transfer?.files.length || ("clipboardData" in e && transfer.getData("text/plain"))) return;
    e.preventDefault();
    if (!compact && transfer.files.length === 1 && /\.(?:md|markdown|txt)$/i.test(transfer.files[0].name)) void importText(transfer.files[0]);
    else void accept([...transfer.files]);
  }
  export function openAI(task?: Task) {
    const from = rich?.state.selection.from ?? input?.selectionStart ?? content.length;
    const to = rich?.state.selection.to ?? input?.selectionEnd ?? from;
    const selected = from !== to;
    const original = content;
    const source = selected ? (rich ? engine?.selectedMarkdown(rich) || "" : publicSelection(original, from, to)) : original;
    if (source === null) { fault = ui.assistant.protectedSelection; return; }
    fault = "";
    ai = { start: from, end: to, original, source, selected, task, metadata: metadataKey };
  }
  function applyAI({ text, mode: action, fields }: Suggestion) {
    if (!ai || content !== ai.original || metadataKey !== ai.metadata || !text.trim()) return false;
    const before = content;
    let updateMeta = false;
    if (action === "title" || action === "summary" || action === "tags") {
      if (!onmetadata) return false;
      onmetadata({ [action === "summary" ? "description" : action]: text });
      updateMeta = true;
    } else {
      if (action === "append") content = before ? before + "\n\n" + text : text;
      else if (action === "replaceAll") content = text;
      else if (rich && isVisual) {
        const start = action === "replace" ? ai.start : ai.end;
        if (!engine?.insertSuggestion(rich, start, ai.end, text)) return false;
      } else {
        const at = action === "replace" ? ai.start : ai.end;
        content = content.slice(0, at) + text + content.slice(ai.end);
        void select(at + text.length);
      }
      if (fields && onmetadata) { onmetadata(fields); updateMeta = true; }
    }
    const after = content;
    if (before !== after && (!isVisual || action === "replaceAll" || action === "append")) snapshot(before);
    void tick().then(() => previousAI = { before, after, metadata: metadataKey, updateMeta });
    return true;
  }
  function revertAI() {
    if (!previousAI || content !== previousAI.after || metadataKey !== previousAI.metadata) return;
    content = previousAI.before;
    if (previousAI.updateMeta) undoMetadata?.();
    previousAI = undefined;
  }
</script>
{#if materials}
  {#await import("./WriterShelf.svelte") then {default: WriterShelf}}
    <WriterShelf {lang} {content} {postId} insert={pasteMaterial} close={()=>materials=false} media={()=>{materials=false;library=true}}/>
  {/await}
{/if}
<div class="writing" class:compact class:continuous class:focus={focusMode}>
  <div class="tools-dock" bind:this={toolbar}>
  <div class="heading">
    <div class="modes">
      {#each modes as item}
        <button type="button" class="m3-state-layer" class:chosen={item === mode} aria-pressed={item === mode}
          disabled={item === "visual" && !allowedRich} onclick={() => setMode(item)}>{item === "split" ? tr.split : cp[item]}</button>
      {/each}
    </div>
    <div class="actions">
      {#if surface==="post"||surface==="moment"}
        <button type="button" class="m3-state-layer" aria-pressed={suggestLinks} disabled={busy||mode==="preview"} title={linkText[1]+" · [["} onclick={()=>suggestLinks=!suggestLinks}>{linkText[1]}</button>
        <button type="button" class="m3-state-layer" disabled={busy} aria-label={lang==="en"?"Writer’s shelf":lang==="ja"?"執筆素材":"写作素材"} title={lang==="en"?"Writer’s shelf":lang==="ja"?"執筆素材":"写作素材"} onclick={()=>materials=true}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4v16M8 4v16M12 4v16M16 5l4 14"/></svg>
        </button>
      {/if}
      <button type="button" class="m3-state-layer" class:chosen={finding} aria-expanded={finding}
        title={findLabels.tools+" (Ctrl+F)"} aria-label={findLabels.tools} onclick={()=>finding?finding=false:openFind()}>
        <Icon icon="material-symbols:search-rounded" width="20"/>
      </button>
      {#if mode === "split"}
        <button type="button" class="m3-state-layer" class:chosen={follow} aria-pressed={follow}
          aria-label={ui.editorView.follow} title={ui.editorView.follow}
          onclick={() => { follow = !follow; skipOffset = targetSection = -1; scrollPreview(); }}>
          <Icon icon="material-symbols:link-rounded" width="20"/>
        </button>
      {/if}
      {#if headings.length}
        <button type="button" class="m3-state-layer" class:chosen={expanded} aria-pressed={expanded}
          onclick={() => { rememberPosition(); expanded = !expanded; }} title={tr.outline}>
          <Icon icon="material-symbols:list-rounded" width="20"/>{tr.outline}
        </button>
      {/if}
      {#if mode !== "preview"}
        <button type="button" class="m3-state-layer" aria-label={cp.selectionTools} title={cp.selectionTools}
          class:chosen={selectionTools} aria-pressed={selectionTools} onclick={toggleSelectionTools}>
          <Icon icon="material-symbols:text-select-start-rounded" width="19"/>
        </button>
      {/if}
      <button type="button" class="assistant m3-state-layer" onclick={() => openAI()} title={tr.ai}>
        <Icon icon="material-symbols:auto-awesome-rounded" width="18"/>{tr.ai}
      </button>
      {#if onfocusmode}
        <button type="button" class="m3-state-layer" aria-label={focusMode ? tr.exit : tr.focus} title={focusMode ? tr.exit : tr.focus} onclick={() => { rememberPosition(); onfocusmode?.(); }}>
          <Icon icon={focusMode ? "material-symbols:fullscreen-exit-rounded" : "material-symbols:fullscreen-rounded"} width="22" />
        </button>
      {/if}
    </div>
  </div>
  {#if finding}
    <FindTools bind:this={findTools} {lang} {content} initial={initialQuery} {goal} {setGoal}
      busy={busy||sending} closeLabel={tr.close} close={()=>finding=false} move={moveToMatch}
      apply={(value,start,end)=>moveToMatch(start,end,value)} />
  {/if}
  {#if !allowedRich && !isVisual}
    <p class="note">{preserveSource === content ? tr.preserved : cp.advanced}</p>
  {/if}
  {#if mode !== "preview"}
    <div class="bar" class:more>
      <button type="button" class="m3-state-layer" disabled={!canUndo} title={tr.undo} aria-label={tr.undo} onclick={() => undo()}>
        <Icon icon="material-symbols:undo-rounded" width="20"/>
      </button>
      <button type="button" class="m3-state-layer" disabled={!canRedo} title={tr.redo} aria-label={tr.redo} onclick={() => undo(true)}>
        <Icon icon="material-symbols:redo-rounded" width="20"/>
      </button>
      <i></i>
      {#each available as key, index}
        <button type="button" class="m3-state-layer" class:chosen={isActive(key)} class:secondary={index >= 7}
          aria-label={tr[key]} title={tr[key] + (hotkeys[key] ? " · " + hotkeys[key] : "")}
          onmousedown={e => e.preventDefault()} onclick={() => format(key)}>
          <Icon icon={toolIcons[key]} width="20"/>
        </button>
      {/each}
      <button type="button" aria-expanded={more} class="m3-state-layer expand" aria-label={cp.more} onclick={() => more = !more}>
        <Icon icon="material-symbols:more-horiz-rounded" width="21"/>
      </button>
      <label class="upload m3-state-layer" title={compact ? cp.attach : tr.image}>
        <Icon icon="material-symbols:add-photo-alternate-outline-rounded" width="21"/>
        <span>{compact ? cp.attach : tr.image}</span>
        <input type="file" multiple class="sr-only" disabled={sending || busy}
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          onchange={event => { const files = [...(event.currentTarget.files || [])]; event.currentTarget.value = ""; void accept(files); }}/>
      </label>
      <button type="button" class="library m3-state-layer" aria-label={ui.library.title} title={ui.library.title}
        disabled={sending || busy || (isVisual && !rich)} onclick={() => { slash = false; library = true; }}>
        <Icon icon="material-symbols:photo-library-outline-rounded" width="20" />
      </button>
    </div>
    {#if currentCell}
      <div class="table-controls" data-table-controls>
        {#each tableActions as cmd}
          <button type="button" class="m3-state-layer" data-table-action={cmd} disabled={!allowedTableAction(currentCell,cmd)}
            onmousedown={e=>e.preventDefault()} onclick={() => tableChange(cmd)}>{cp[cmd]}</button>
        {/each}
      </div>
    {/if}
    {#if linkPanel}
      <form class="link" onsubmit={e => { e.preventDefault(); link(); }}>
        <input id={id+"-url"} bind:value={href} aria-label={videoPanel ? tr.videoUrl : cp.link}
          placeholder={videoPanel ? tr.videoUrl : cp.link} oninput={() => fault = ""}
          onkeydown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); linkPanel = false; fault = ""; } }} />
        {#if videoPanel && onvideo}
          <button type="button" class="chosen" onclick={() => {
            if (!videoFromInput(href.trim())) { fault = tr.badVideo; return; }
            onvideo?.(href.trim());
            linkPanel = false;
            fault = "";
          }}>{cp.videoCard}</button>
        {/if}
        <button type="submit" class="chosen">{cp.add}</button>
        {#if !videoPanel && rich}<button type="button" onclick={() => {href = ""; void link();}}>{cp.remove}</button>{/if}
        <button type="button" onclick={() => {linkPanel = false; fault = "";}}>{ui.cancel}</button>
      </form>
    {/if}
  {/if}
  </div>
  {#if fault}<p role="alert">{fault}</p>{/if}
  {#if previousAI && previousAI.after === content && previousAI.metadata === metadataKey}
    <button type="button" class="chosen" onclick={revertAI}>{ui.assistant.undo}</button>
  {/if}
  <div class="canvas" class:split={mode === "split"} bind:this={canvas}>
    {#if canvas && toolbar && selectionTools && mode !== "preview" && (isVisual ? host : input)}
      {#key mode}
        <SelectionBar {lang} {canvas} {toolbar} enabled={selectionTools} body={isVisual ? host : input!}
          disabled={!!ai || gridOpen || slash || linkPanel || library || sending || busy}
          action={which => {
            if (which === "ai") openAI();
            else if (which === "hide") toggleSelectionTools();
            else if (which === "link") showLink();
            else void format("bold");
          }}/>
      {/key}
    {/if}
    {#if expanded && headings.length}
      <nav aria-label={tr.outline}>
        {#each headings as item, index}
          <button type="button" style:padding-inline-start={Math.min(item.depth, 4)*.6 + "rem"} onclick={() => goTo(index)}>{item.title}</button>
        {/each}
      </nav>
    {/if}
    {#if suggestLinks&&mode!=="preview"}
      <div class="related">
        <small>{linkText[1]}</small>
        {#if fetching}<progress aria-label={linkText[1]}></progress>{:else}
          {#if canManage(authStore.user)&&!privatePost&&!hasMemberContent(content)&&suggestions.length}
            <button type="button" disabled={thinking} onclick={linkAdvice}>{thinking?"AI…":"AI 推荐位置"}</button>
          {/if}
          {#each suggestions as ref,i}
            <button type="button" class="m3-state-layer" onmousedown={e=>e.preventDefault()} onclick={()=>applyRef(ref,false)}>{i+1}. {ref.title}</button>
          {:else}<small>{linkText[2]}</small>{/each}
          {#if reason}<small style="white-space:pre-wrap;max-height:9rem;overflow:auto;flex-basis:100%">{reason}</small>{/if}
        {/if}
      </div>
    {/if}
    {#if wiki.open}
      <div class="commands" bind:this={menu}>
        <small>{linkText[0]} · [[</small>
        {#each wiki.rows as ref,i}
          <button type="button" class="m3-state-layer" class:chosen={i===wiki.index}
            onmousedown={e=>e.preventDefault()} onclick={()=>applyRef(ref)}>{ref.title}</button>
        {/each}
      </div>
    {:else if slash}
      <div class="commands" bind:this={menu}>
        <small>{ui.library.commands} · /{slashQuery}</small>
        {#each commands as key, index}
          <button type="button" class="m3-state-layer" id={id + "-option-" + index} class:chosen={index === slashIndex}
            onmousedown={e => e.preventDefault()} onclick={() => runCommand(key)}><Icon icon={toolIcons[key]} width="19"/>{tr[key]}</button>
        {/each}
      </div>
    {/if}
    {#if isVisual}
      <div class="rich custom-md" id={id + "-visual"} bind:this={host}></div>
    {:else if mode !== "preview"}
      <textarea {id} bind:this={input} use:growText={content} aria-label={tr.body} bind:value={content} placeholder={hint}
        onselect={trackSource} onclick={trackSource} onkeyup={trackSource} onfocus={trackSource}
        onbeforeinput={beforeInput} oninput={() => { trackSource();syncSlash();if(!slash)wiki.update(input); }} onkeydown={keyboard} onpaste={receive} onscroll={scrollPreview}
        ondragover={e => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); }} ondrop={receive}
        rows={continuous ? 1 : 20} spellcheck="false"></textarea>
    {/if}
    {#if mode === "preview" || mode === "split"}
      <div class="preview prose dark:prose-invert max-w-none custom-md" bind:this={previewPane}>
        {#if preview}
          <MarkdownContent content={preview} onRendered={() => { restorePosition(); scrollPreview(); }} />
        {:else}<p class="note">{tr.none}</p>{/if}
      </div>
    {/if}
  </div>
  <div class="meta">
    <StoragePicker {lang} bind:value={mediaStorage} onchange={changeMediaStorage} label={tr.destination} uploadOnly />
    <span>
      {#if sending}{cp.inserting} · {/if}
      {#if selectionLength}{cp.selection} {selectionLength} · {/if}
      {stats.chars}{#if goal} / {goal}{/if} {tr.chars} · {stats.minutes} {tr.read}
      {#if goal}<progress class="goal" aria-label={findLabels.goal} value={Math.min(stats.chars,goal)} max={goal}></progress>{/if}
    </span>
  </div>
</div>
{#if gridOpen}
  <TableSize {lang} choose={insertGrid} close={() => gridOpen = false} />
{/if}
{#if library}
  <ImageLibrary {lang} storage={mediaStorage}
    oninserted={() => {
      if (rich && !rich.isDestroyed) rich.view.focus();
      else input?.focus({ preventScroll: true });
    }} oninsert={urls => void insertImages(urls)} onaudio={clips => void insertAudio(clips)} onclose={() => library = false}/>
{/if}
{#if ai}
  <WritingAssistant {lang} {surface} source={ai.source} selected={ai.selected} {title} initial={ai.task}
    privatePost={privatePost || hasMemberContent(content)} onapply={applyAI} onclose={() => ai = undefined}/>
{/if}

<style>
  .goal { width:5rem;height:.38rem;margin-inline-start:.3rem;accent-color:var(--primary);vertical-align:middle;border:0;border-radius:1rem;background:var(--surface-container-highest);overflow:hidden; }
  .goal::-webkit-progress-bar { background:var(--surface-container-highest); }
  .goal::-webkit-progress-value { background:var(--primary);border-radius:1rem; }
  .goal::-moz-progress-bar { background:var(--primary);border-radius:1rem; }
  .writing { display: flex; flex-direction: column; min-width: 0; min-height: 0; font-size: .83rem; color: var(--on-surface); }
  .heading, .bar, .meta, .modes, .actions, .link, button, .upload { display: flex; align-items: center; gap: .38rem; flex-wrap: wrap; }
  .heading, .meta { justify-content: space-between; gap: .65rem; padding-block: .55rem; }
  .modes { padding: .2rem; background: var(--surface-container-low); border-radius: 1.25rem; gap: .1rem; }
  .modes button { padding: .45rem .82rem; font-weight: 550; }
  .modes button.chosen { background: var(--surface); color: var(--primary); box-shadow: 0 1px 4px rgb(0 0 0 / .1); }
  .actions button { padding-inline: .7rem; }
  .assistant { color: var(--primary); background: color-mix(in srgb, var(--primary) 9%, transparent); }
  button, .upload { min-height: 2.2rem; min-width: 2.2rem; padding: .35rem; border-radius: 1.1rem; justify-content: center; cursor: pointer; transition: background 120ms; }
  button:disabled { opacity: .42; cursor: default; }
  .chosen { color: var(--on-primary-container); background: var(--primary-container); }
  button:focus-visible, .upload:focus-within, .link input:focus { outline: 2px solid var(--primary); outline-offset: 1px; }
  .bar { gap: .1rem; padding: .25rem; background: var(--surface-container-low); border-radius: 1rem; border: 1px solid color-mix(in srgb, var(--outline-variant) 45%, transparent); }
  .bar button, .upload { border-radius: .7rem; }
  .library { color: var(--primary); }
  .related{display:flex;align-items:center;flex-wrap:wrap;gap:.4rem;grid-column:1/-1;padding:.5rem;overflow-wrap:anywhere}
  .related button{background:var(--primary-container);color:var(--on-primary-container);border-radius:1rem;padding:.55rem .85rem}
  .commands small { padding: .25rem .65rem; color: var(--on-surface-variant); }
  .upload { padding-inline: .65rem; margin-left: auto; color: var(--primary); font-weight: 600; }
  .bar i { height: 1.15rem; width: 1px; margin: 0 .25rem; background: var(--outline-variant); }
  .table-controls { display: flex; overflow-x: auto; gap: .2rem; padding: .18rem .22rem; border-radius: .9rem; background: var(--surface-container-low); scrollbar-width: thin; }
  .table-controls button { white-space: nowrap; flex-shrink: 0; padding-inline: .65rem; min-height: 2.55rem; }
  .table-controls button[data-table-action^="delete"], .table-controls button:last-child { color: var(--error); }
  @media (pointer:coarse) { .table-controls button { min-height: 44px; } }
  .bar .expand { display: none; }
  .link { padding: .5rem 0; }
  .link input { flex: 1; min-width: 0; border-radius: .8rem; padding: .65rem; background: var(--surface-container); }
  .link button { padding-inline: .9rem; }
  .canvas { display: flex; position: relative; min-width: 0; gap: 1rem; flex: 1; margin-top: .6rem; }
  textarea, .rich, .preview { min-width: 0; flex: 1 1 0; height: clamp(310px, 48dvh, 53rem); overflow: auto; overscroll-behavior: contain; overflow-wrap: anywhere; color: var(--on-surface); }
  textarea { resize: vertical; line-height: 1.8; padding: 1rem; font: .95rem/1.8 ui-monospace, monospace; background: var(--surface-container-low); border: 1px solid var(--outline-variant); border-radius: 1rem; outline: none; }
  textarea:focus { border-color: var(--primary); }
  .preview, .rich :global(.tiptap) { padding: 1rem; font-size: 1rem; line-height: 1.85; }
  .rich :global(.tiptap) { min-height: 100%; outline: none; }
  .rich :global(.tiptap p.is-editor-empty:first-child::before) { float: left; height: 0; color: var(--on-surface-variant); opacity: .7; content: attr(data-placeholder); pointer-events: none; }
  .rich :global(.tiptap > :first-child) { margin-top: 0; }
  .rich :global(.tiptap > :last-child) { margin-bottom: 0; }
  .rich :global(.tiptap table) { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .rich :global(.tiptap :is(th,td)) { border: 1px solid var(--outline-variant); min-width: 3rem; padding: .4rem; }
  .rich :global(.tiptap :is(th,.selectedCell)) { background: var(--surface-container); }
  .rich :global(.tiptap h2) { font-weight: 700; font-size: 1.55rem; }
  .rich :global(.tiptap h3) { font-weight: 600; font-size: 1.26rem; }
  .rich :global(.tiptap pre) { background: var(--surface-container); padding: 1rem; border-radius: 1rem; overflow: auto; }
  .rich :global(.tiptap img), .preview :global(img) { max-width: 100%; height: auto; max-height: 24rem; object-fit: contain; border-radius: 1rem; }
  .rich :global(.ProseMirror-selectednode) { outline: 2px solid var(--primary); }
  .rich :global(.tiptap ul) { list-style: disc; padding-left: 1.5rem; }
  .rich :global(.tiptap ol) { list-style: decimal; padding-left: 1.5rem; }
  .rich :global(.tiptap blockquote) { margin-block: .75rem; border-inline-start: 3px solid var(--primary); padding-inline-start: 1rem; }
  .rich :global(.tiptap a) { color: var(--primary); text-decoration: underline; }
  .meta, .note { color: var(--on-surface-variant); font-size: .8rem; }
  .meta { gap: .25rem; }
  .note, [role="alert"] { padding: .35rem .5rem; }
  [role="alert"] { color: var(--error); }
  .commands, nav { display: flex; flex-direction: column; padding: .5rem; background: var(--surface-container-low); border-radius: 1rem; font-size: .8rem; overflow: auto; max-height: 46dvh; width: min(12rem, 25%); }
  .commands { position: absolute; z-index: 3; left: .65rem; top: .65rem; box-shadow: 0 10px 34px rgb(0 0 0 / .15); background: var(--surface); width: min(15rem, 95%); max-height: min(65%,18rem); }
  nav button, .commands button { justify-content: start; padding-inline: .65rem; text-align: left; flex: none; overflow-wrap: anywhere; }
  .compact :is(.rich, .preview, textarea) { height: clamp(10rem, 22dvh, 18rem); }
  .focus :is(.rich, .preview, textarea) { height: calc(100dvh - 20rem); min-height: 14rem; }
  @media (max-width: 1030px) {
    .bar:not(.more) .secondary { display: none; }
    .bar .expand { display: flex; }
  }
  @media (max-width: 760px) {
    .canvas { flex-direction: column; gap: .4rem; }
    nav { width: 100%; max-height: 9rem; }
    textarea, .rich, .preview { font-size: 16px; flex: auto; width: 100%; min-height: 14rem; height: 43dvh; }
    .split :is(.preview,textarea) { height: 27dvh; min-height: 10rem; }
    .compact :is(.rich, .preview, textarea) { min-height: 8rem; }
    .bar:not(.more) button:nth-of-type(4),
    .bar:not(.more) button:nth-of-type(n+6):not(.expand):not(.library) { display: none; }
    .bar i, .upload span { display: none; }
    .bar { gap: 0; padding: .16rem; }
    .bar button, .upload { min-height: 42px; min-width: min(42px, calc((100% - 2px)/7)); padding: .25rem; }
    .heading { gap: .45rem; }
    .modes { max-width: 100%; }
    .modes button { padding: .35rem .6rem; min-height: 38px; }
    .actions button { min-height: 40px; }
    .meta { flex-wrap: wrap; }
  }
  /* Independent pages use a reading column. Only a second, synchronized
     preview can scroll independently. The body never captures a wheel. */
  .continuous { --editor-room: calc(var(--workspace-h, 75dvh) - var(--tools-h, 7rem) - 1.5rem); }
  .continuous .tools-dock {
    position: sticky; top: 0; z-index: 4; background: var(--surface); padding-bottom: .45rem;
    border-bottom: 1px solid color-mix(in srgb, var(--outline-variant) 55%, transparent);
  }
  .continuous .bar { background: transparent; border: 0; padding: .05rem 0; }
  .continuous .heading { padding-block: .42rem; }
  .continuous .canvas { flex: none; align-items: start; margin-block: .5rem 1rem; }
  .continuous .canvas :is(textarea, .rich, .preview) {
    height: auto; min-height: clamp(16rem, 48dvh, 40rem); overflow: visible; overscroll-behavior: auto;
    border: none; border-radius: 0; padding: 0; background: transparent;
  }
  .continuous .canvas textarea {
    field-sizing: content; overflow: hidden; resize: none; padding-block: .6rem;
    white-space: pre-wrap; font: 1rem/1.95 ui-monospace, monospace; color: inherit;
  }
  .continuous .rich :global(.tiptap), .continuous .canvas .preview {
    min-height: clamp(16rem, 48dvh, 40rem); padding: .6rem 0;
    font-size: clamp(1rem, 1.2vw, 1.12rem); line-height: 1.92; letter-spacing: .012em;
  }
  .continuous .rich :global(.tiptap > p) { margin-block: 0 1.05em; }
  .continuous .rich :global(.tiptap > :is(h1,h2,h3,h4,h5,h6)) { margin-block: 1.4em .6em; line-height: 1.45; }
  .continuous .rich :global(.tiptap > :first-child) { margin-top: 0; }
  .continuous .rich :global(.tiptap img), .continuous .preview :global(img) { max-height: none; }
  .continuous .rich :global(.tiptap > :last-child) { margin-bottom: 0; }
  .continuous .meta { border-top: 1px solid var(--outline-variant); padding-block: .85rem; }
  .continuous.compact :is(.canvas textarea, .canvas .preview, .canvas .rich, .rich :global(.tiptap)) { min-height: clamp(9rem, 28dvh, 21rem); }
  .continuous.focus :is(.canvas textarea, .canvas .preview, .canvas .rich, .rich :global(.tiptap)) { min-height: 65dvh; }
  .continuous .canvas.split .preview {
    position: sticky; top: calc(var(--tools-h) + .6rem); height: max(10rem, var(--editor-room));
    min-height: 0; overflow: auto; padding: .65rem 1rem; border-inline-start: 1px solid var(--outline-variant);
  }
  .continuous .canvas.split textarea { min-height: max(10rem, var(--editor-room)); }
  .continuous nav {
    position: sticky; top: calc(var(--tools-h) + .6rem); max-height: max(8rem, var(--editor-room));
    flex-shrink: 0; scroll-padding-block: .5rem;
  }
  .continuous .commands { max-height: min(17rem, var(--editor-room)); }
  .continuous .canvas:has(.commands) { isolation: isolate; }
  .continuous .preview :global(:first-child:is(h1,h2,h3,h4,h5,h6)) { margin-top: 0; }
  @media (max-width: 760px) {
    .continuous .heading { gap: .2rem; }
    .continuous .actions { gap: .22rem; }
    .continuous .actions button { padding-inline: .5rem; }
    .continuous .modes button { font-size: .81rem; padding-inline: .5rem; }
    .continuous .canvas.split .preview {
      top: auto; bottom: 0; height: var(--phone-preview); flex: none; background: var(--surface);
      border: 0; border-top: 1px solid var(--outline-variant); padding-inline: .15rem;
    }
    .continuous nav { position: sticky; z-index: 2; max-height: min(32dvh, 14rem); }
  }
  @media (max-height: 540px) {
    .continuous .tools-dock { position: static; }
    .continuous nav { position: static; }
  }
</style>
