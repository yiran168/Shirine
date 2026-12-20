import { unified } from "unified";
import remarkParse from "remark-parse";
import { toString as nodeText } from "mdast-util-to-string";
import { visit } from "unist-util-visit";
import { parseDocument } from "yaml";
import { inputTags } from "../../../shared/content-tags";
import { draftDocumentBudget, fitsContentRow } from "../../../shared/content-size";
import { editorMediaPath, stableEditorMedia } from "./media-library";
import { filePath, imageFile, inlineImage, ImportFailure, localLookup, maxDocument, remoteImage } from "./import-media";

export type ArticleFields = {title:string; description:string; tags:string; category:string};
type Range = {start:number; end:number};
type Asset = { name:string; raw:string; type:"local"|"remote"|"embedded"; file?:File; cover:boolean; ranges:Range[] };
export type MarkdownPlan = {
  fields:ArticleFields; body:string; image:string; assets:Asset[]; missing:ImportFailure[]; external:number;
  restore:(text:string)=>string;
};
export type MarkdownDraft = Omit<ArticleFields,"tags"> & {tags:string[];image:string;content:string;draft:true};
type Upload = (file:File,storage:string)=>Promise<{success:boolean;url?:string;error?:string}>;
const parser=unified().use(remarkParse);

export function documentChoices(files:File[]) {
  return files.filter(f=>/\.(?:md|markdown)$/i.test(f.name) && !f.name.startsWith("._"))
    .sort((a,b)=>filePath(a).split("/").length-filePath(b).split("/").length || filePath(a).localeCompare(filePath(b)));
}

function frontMatter(source:string) {
  if (!/^---[ \t]*\n/.test(source)) return {body:source,data:{} as Record<string,unknown>};
  const end=/\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source);
  if (!end) return {body:source,data:{} as Record<string,unknown>};
  try {
    const doc=parseDocument(source.slice(source.indexOf("\n")+1,end.index), {schema:"failsafe",prettyErrors:false});
    if (doc.errors.length || doc.warnings.length) throw new Error();
    const data=doc.toJS({maxAliasCount:0}) ?? {};
    if (typeof data!=="object" || Array.isArray(data)) throw new Error();
    return {body:source.slice(end.index+end[0].length),data:data as Record<string,unknown>};
  } catch { throw new ImportFailure("mdHeader"); }
}

const scalar=(value:unknown)=>typeof value==="string" ? value.trim() : "";
function names(value:unknown) {
  return inputTags((Array.isArray(value)?value:[value]).map(scalar).join(",")).join(", ");
}

async function decode(file:File) {
  if (file.size>maxDocument) throw new ImportFailure("mdLimit");
  try {
    const buffer=await file.arrayBuffer();
    const bytes=new Uint8Array(buffer);
    const encoding=bytes[0]===0xff&&bytes[1]===0xfe?"utf-16le":bytes[0]===0xfe&&bytes[1]===0xff?"utf-16be":"utf-8";
    const text=new TextDecoder(encoding,{fatal:true}).decode(buffer).replace(/\r\n?/g,"\n");
    if (text.includes("\0")) throw new Error();
    return text;
  } catch { throw new ImportFailure("mdEncoding"); }
}

// The Markdown tree distinguishes real images from examples, fenced code,
// inline code and ordinary links. Replace only destinations, preserving
// spacing, alt syntax, titles and reference-style definitions.
function destination(body:string, range:Range, definition:boolean):Range {
  const raw=body.slice(range.start,range.end);
  let i=definition?1:2;
  let level=1;
  for (;i<raw.length && level;i++) {
    if (raw[i]==="\\") i++;
    else if (raw[i]==="[") level++;
    else if (raw[i]==="]") level--;
  }
  if (raw[i] !== (definition ? ":" : "(")) throw new ImportFailure("mdInvalid");
  i++;
  while (/\s/.test(raw[i] || "")) i++;
  const angled=raw[i]==="<";
  if (angled) i++;
  const start=i;
  level=0;
  for (;i<raw.length;i++) {
    if (raw[i]==="\\") { i++; continue; }
    if (angled) { if (raw[i]===">") break; continue; }
    if (raw[i]==="(") level++;
    if (raw[i]===")" && level--===0) break;
    if (/\s/.test(raw[i])) break;
  }
  return {start:range.start+start,end:range.start+i};
}

function extract(body:string) {
  const tree=parser.parse(body);
  const first=tree.children[0];
  const heading=first?.type==="heading" && first.depth===1 ? first : undefined;
  const title=heading && nodeText(heading).trim();
  const from=title ? heading.position?.end.offset ?? 0 : 0;
  const references=new Set<string>(), defined=new Set<string>();
  const found:{url:string;range:Range}[]=[];
  visit(tree,"imageReference",node=>{references.add(node.identifier);});
  visit(tree,node=>{
    if (node.type!=="image" && node.type!=="definition") return;
    if (node.type==="definition") {
      if (!references.has(node.identifier) || defined.has(node.identifier)) return;
      defined.add(node.identifier);
    }
    const start=node.position?.start.offset, end=node.position?.end.offset;
    if (start==null || end==null || start<from) return;
    const pos=destination(body,{start,end},node.type==="definition");
    found.push({url:node.url,range:{start:pos.start-from,end:pos.end-from}});
  });
  return {title,found,body:body.slice(from)};
}

function safeName(value:string) {
  try { return decodeURIComponent(value).slice(-140); } catch { return value.slice(-140); }
}

export async function inspectMarkdown(source:File, files:File[]):Promise<MarkdownPlan> {
  const {body:input,data}=frontMatter(await decode(source));
  // A large embedded image would otherwise turn into millions of parser tokens.
  const embedded=new Map<string,string>();
  const prefix=`shirine-inline-${crypto.randomUUID()}-`;
  const compact=input.replace(/data:image\/[\w.+-]+;base64,[a-z0-9+/]+=*/gi,raw=>{
    const key=prefix+embedded.size+"-end";
    embedded.set(key,raw);
    return key;
  });
  const restore=(text:string)=>embedded.size ? text.replace(new RegExp(prefix+"\\d+-end","g"),key=>embedded.get(key)??key) : text;
  if (new TextEncoder().encode(compact).length>draftDocumentBudget+128_000) throw new ImportFailure("mdLargeDoc");
  const {body,title,found}=extract(compact);
  const fields={
    title: (title && restore(title)) || scalar(data.title) || source.name.replace(/\.[^.]+$/,"").trim(),
    category:scalar(data.category) || names(data.categories).split(",")[0],
    description:scalar(data.description)||scalar(data.summary)||scalar(data.excerpt),
    tags:names(data.tags),
  };
  if (!fields.title || !body.trim()) throw new ImportFailure("mdEmpty");
  const image=scalar(data.image)||scalar(data.cover);
  const plan:MarkdownPlan={fields,image,body,assets:[],missing:[],external:0,restore};
  const lookup=localLookup(source,files);
  const assets=new Map<string|File,Asset>();
  const missing=new Set<string>();
  async function add(url:string,range?:Range) {
    const raw=embedded.get(url)??url;
    if (missing.has(raw) || /^\/api\/(?:upload\/)?blob\//.test(raw)) return;
    try {
      let asset=assets.get(raw);
      if (!asset) {
        const inline=/^data:/i.test(raw);
        const external=/^(?:https?:)?\/\//i.test(raw);
        if (!external && !inline && /^[a-z][a-z0-9+.-]*:/i.test(raw)) throw new ImportFailure("mdBlocked","URL");
        const local=inline||external?undefined:lookup(raw);
        if (!local && /^\/(?:assets|images|avatars|favicon|logo|pio)\//.test(raw)) return;
        if (!inline && !external && !local) throw new ImportFailure("mdMissing",safeName(raw.split(/[?#]/,1)[0]));
        asset=local ? assets.get(local) : undefined;
        if (!asset) {
          let name=local?.name || "image-"+(plan.assets.length+1);
          if (external) {
            try {
              const url=new URL(raw,"https://example.org");
              name=url.host+" / "+safeName(url.pathname.split("/").pop() || name);
            } catch { throw new ImportFailure("mdBlocked","URL"); }
            plan.external++;
          }
          const file=local ? await imageFile(local,local.name) : inline ? await inlineImage(raw,name) : undefined;
          asset={name,raw,type:external?"remote":inline?"embedded":"local",file,cover:false,ranges:[]};
          plan.assets.push(asset);
          if (local) assets.set(local,asset);
        }
        assets.set(raw,asset);
      }
      if (range) asset.ranges.push(range);
      else asset.cover=true;
    } catch (error) {
      missing.add(raw);
      plan.missing.push(error instanceof ImportFailure ? error : new ImportFailure("mdInvalid"));
    }
    if (plan.assets.length+plan.missing.length>250) throw new ImportFailure("mdCount");
  }
  if (image) await add(image);
  for (const ref of found) await add(ref.url,ref.range);
  return plan;
}

export function makeDraft(plan:MarkdownPlan, fields:ArticleFields, urls:Map<Asset,string>):MarkdownDraft {
  let image=plan.image;
  const spans:{start:number;end:number;url:string}[]=[];
  for (const asset of plan.assets) {
    const url=urls.get(asset);
    if (!url) continue;
    if (asset.cover) image=url;
    for (const range of asset.ranges) spans.push({...range,url});
  }
  const chunks:string[]=[];
  let from=0;
  for (const span of spans.sort((a,b)=>a.start-b.start)) {
    chunks.push(plan.body.slice(from,span.start),span.url);
    from=span.end;
  }
  chunks.push(plan.body.slice(from));
  // Avoid trimming first-line indentation in an indented code block.
  const content=stableEditorMedia(plan.restore(chunks.join("")).replace(/^(?:[ \t]*\n)+/,""));
  const draft={...fields,title:fields.title.trim(),tags:inputTags(fields.tags),content,image:editorMediaPath(image),draft:true as const};
  if (!draft.title || !content.trim()) throw new ImportFailure("mdEmpty");
  if (!fitsContentRow({json:JSON.stringify(draft)},draftDocumentBudget-2048)) throw new ImportFailure("mdLargeDoc");
  return draft;
}

/** Reuse already uploaded objects when retrying the same selection and bucket. */
export async function transferMarkdown(plan:MarkdownPlan, fields:ArticleFields, options:{
  storage:string; remote:boolean; upload:Upload; signal:AbortSignal; done:Map<Asset,string>;
  progress:(index:number,total:number,asset:string)=>void;
}) {
  const {storage,remote,signal,done,progress,upload}=options;
  if (plan.missing.length) throw plan.missing[0];
  const requested=plan.assets.filter(asset=>asset.file || remote);
  if (requested.length && !storage) throw new ImportFailure("mdTransfer");
  const urls=new Map<Asset,string>();
  const warnings:ImportFailure[]=[];
  // Reserve the longest generated address including a storage channel prefix.
  const estimate=new Map<Asset,string>();
  for (const item of requested) estimate.set(item,"/api/blob/"+ "x".repeat(item.file ? 140 : Math.max(140,item.raw.length)));
  makeDraft(plan,fields,estimate);
  for (const [index,item] of requested.entries()) {
    signal.throwIfAborted();
    progress(index+1,requested.length,item.name);
    if (done.has(item)) { urls.set(item,done.get(item)!); continue; }
    try {
      const file=item.file ?? await remoteImage(item.raw,"remote-"+(index+1),signal);
      signal.throwIfAborted();
      const result=await upload(file,storage);
      if (!result.success || !result.url || !/^\/api\/(?:upload\/)?blob\//.test(result.url))
        throw new ImportFailure("mdTransfer",item.name+(result.error ? " · "+result.error : ""));
      const key=editorMediaPath(result.url);
      done.set(item,key);
      urls.set(item,key);
    } catch (error) {
      if (signal.aborted) throw error;
      const issue=error instanceof ImportFailure ? error : new ImportFailure("mdTransfer",item.name+(error instanceof Error?" · "+error.message:""));
      if (item.file) throw issue;
      warnings.push(issue);
    }
  }
  signal.throwIfAborted();
  return {draft:makeDraft(plan,fields,urls),warnings};
}
