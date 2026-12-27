import { uploadFile } from "@/services/api";
import { editorMediaPath } from "./media-library";
import { remoteImage } from "./import-media";

export async function transferImage(address:string,storage:string,signal:AbortSignal,actor:number) {
  if (!storage || address.length>2048) return;
  let name:string;
  try {name=decodeURIComponent(new URL(address).pathname.split("/").pop() || "image");} catch {return;}
  const file=await remoteImage(address,name,signal);
  signal.throwIfAborted();
  const result=await uploadFile(file,storage,undefined,{actor,signal});
  if (!result.success || !result.url) throw new Error("transfer failed");
  return editorMediaPath(result.url);
}
