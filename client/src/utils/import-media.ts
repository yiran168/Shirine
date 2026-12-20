import { imageLimit, imageName, imageType } from "../../../shared/image-type";

export type ImportIssue = "mdNone" | "mdLimit" | "mdEncoding" | "mdEmpty" | "mdHeader" |
  "mdMissing" | "mdAmbiguous" | "mdInvalid" | "mdLargeImage" | "mdLargeDoc" | "mdBlocked" | "mdFetch" | "mdTimeout" |
  "mdFailed" | "mdTransfer" | "mdCount";
export class ImportFailure extends Error {
  constructor(readonly reason:ImportIssue, readonly item="") { super(reason); }
}

export const maxDocument = 10 * 1024 * 1024;
export const filePath = (file:File) => (file.webkitRelativePath || file.name).replaceAll("\\","/").normalize("NFC");
export const inlinePattern = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,([a-zA-Z0-9+/]+=*)$/i;

function normalizePath(input:string) {
  const parts:string[]=[];
  for(const part of input.normalize("NFC").replaceAll("\\","/").split("/")) {
    if (!part || part===".") continue;
    if (part==="..") {
      if (!parts.length) return "";
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

export function localLookup(source:File,files:File[]) {
  const path=filePath(source);
  const dir=path.slice(0,path.lastIndexOf("/")+1);
  const root=dir.split("/")[0];
  const indexed=new Map<string,File[]>();
  const add=(name:string,file:File)=>{
    const list=indexed.get(name) || [];
    if (!list.includes(file)) list.push(file);
    indexed.set(name,list);
  };
  for (const file of files) {
    if (file===source) continue;
    const name=filePath(file);
    add(name,file);
    if (!source.webkitRelativePath) add(file.name,file);
    if (root && name.startsWith(root+"/")) add(name.slice(root.length+1),file);
  }
  return (raw:string) => {
    let name=raw.split(/[?#]/,1)[0];
    try { name=decodeURIComponent(name); } catch { /* A literal percent can be part of a local name. */ }
    const asWritten=normalizePath(raw);
    if (raw!==name && asWritten) {
      const exact=indexed.get(normalizePath(dir+raw)) || indexed.get(asWritten);
      if (exact?.length===1) return exact[0];
      if (exact?.length) throw new ImportFailure("mdAmbiguous",name);
    }
    const relative=normalizePath(dir+name);
    const absolute=normalizePath(name);
    const variants=name.startsWith("/") ? [absolute,"public/"+absolute,"static/"+absolute] : [relative,absolute];
    if (!source.webkitRelativePath && !name.startsWith("/")) variants.push(name.split(/[\\/]/).pop() || "");
    for (const variant of variants) {
      const list=indexed.get(variant);
      if (!list) continue;
      if (list.length>1) throw new ImportFailure("mdAmbiguous",name);
      return list[0];
    }
  };
}

export async function imageFile(blob:Blob, name:string) {
  if (blob.size>imageLimit) throw new ImportFailure("mdLargeImage",name);
  const type=imageType(await blob.slice(0,4096).arrayBuffer());
  if (!type) throw new ImportFailure("mdInvalid",name);
  return new File([blob],imageName(name,type),{type});
}

export async function inlineImage(raw:string,name:string) {
  const encoded=raw.match(inlinePattern)?.[1];
  if (!encoded) throw new ImportFailure("mdInvalid",name);
  if (encoded.length>Math.ceil(imageLimit/3)*4) throw new ImportFailure("mdLargeImage",name);
  let binary:string;
  try { binary=atob(encoded); } catch { throw new ImportFailure("mdInvalid",name); }
  const bytes=new Uint8Array(binary.length);
  for (let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
  return imageFile(new Blob([bytes]),name);
}

export function publicImageUrl(raw:string) {
  try {
    const url=new URL(raw);
    const host=url.hostname.toLowerCase();
    if (url.protocol!=="https:" || url.port || url.username || url.password || !host.includes(".")
      || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) || /^\d+(?:\.\d+)*$/.test(host)
      || /(?:^|\.)(?:internal|localhost|local|test|invalid|lan|home|onion|localdomain|arpa)$/.test(host)
      || /\/api\/(?:upload\/)?blob\//i.test(url.pathname)
      || (typeof location!=="undefined" && url.origin===location.origin)) return null;
    return url;
  } catch { return null; }
}

/** Fetch only on explicit opt-in, from the browser, never with server
 * credentials. A redirect or CORS failure leaves the original URL intact. */
export async function remoteImage(raw:string, name:string, signal:AbortSignal) {
  const url=publicImageUrl(raw);
  if (!url) throw new ImportFailure("mdBlocked",name);
  const timer=new AbortController();
  const timeout=setTimeout(()=>timer.abort(),12000);
  const abort=()=>timer.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort",abort,{once:true});
  try {
    const response=await fetch(url,{credentials:"omit",mode:"cors",redirect:"error",referrerPolicy:"no-referrer",signal:timer.signal});
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new ImportFailure("mdFetch",name+" · HTTP "+response.status);
    }
    const stream=response.body.getReader();
    let size=0;
    const chunks:BlobPart[]=[];
    try {
      if (Number(response.headers.get("Content-Length"))>imageLimit) throw new ImportFailure("mdLargeImage",name);
      while (true) {
        const {value,done}=await stream.read();
        if (done) break;
        size+=value.byteLength;
        if (size>imageLimit) throw new ImportFailure("mdLargeImage",name);
        chunks.push(new Uint8Array(value));
      }
    } finally { await stream.cancel().catch(()=>{}); }
    return await imageFile(new Blob(chunks),name);
  } catch (error) {
    if (error instanceof ImportFailure || signal.aborted) throw error;
    throw new ImportFailure(timer.signal.aborted ? "mdTimeout":"mdFetch",name);
  } finally { clearTimeout(timeout); signal.removeEventListener("abort",abort); }
}
