import { request } from "../services/api";
import type { QueueReviewStep, WorkInput, WorkStats, WorkPolicy, WorkJob, WorkMember, WorkComment, WorkDetail, WorkKind } from "../../../shared/workbench";

export type RecordView="all"|"ready"|"trash"|"failed"|"undo";
export type Command="approve"|"draft"|"cancel"|"restore"|"undo";
export type Target=WorkComment|WorkMember;
type Page<T>={items:T[];more:boolean};

async function call<T>(path:string, body?:unknown, method=body ? "POST" : "GET", signal?:AbortSignal) {
  const result=await request<T>("/admin/workbench/"+path,{
    method,body:body ? JSON.stringify(body) : undefined,signal,
  });
  if (!result.success || !result.data) throw new Error(result.code || "unavailable");
  return result.data;
}

export const workbench = {
  status:(signal?:AbortSignal)=>call<WorkStats>("status",undefined,"GET",signal),
  save:(rules:WorkPolicy,stats:WorkStats)=>call<WorkStats>("rules",{...rules,origin:stats.origin,model:stats.model},"PUT"),
  reviewPending:(version:number,through:number,before:number,target="")=>
    call<QueueReviewStep>("review-pending",{version,through,before,target}),
  targets:(kind:WorkKind,q:string,before?:number,signal?:AbortSignal)=>
    call<Page<Target>>("targets?"+new URLSearchParams({kind,q,before:String(before||"")}),undefined,"GET",signal),
  run:(input:WorkInput,version:number,direct:boolean,requestId:string)=>
    call<WorkDetail>("jobs",{...input,version,direct,requestId}),
  jobs:(view:RecordView,before?:number,signal?:AbortSignal)=>
    call<Page<WorkJob>>("jobs?view="+view+(before ? "&before="+before : ""),undefined,"GET",signal),
  job:(id:number,signal?:AbortSignal)=>call<WorkDetail>("jobs/"+id,undefined,"GET",signal),
  decide:(id:number,command:Command)=>call<WorkDetail>("jobs/"+id+"/"+command,command==="undo"?{confirm:true}:{}),
};
export function localTime(stamp:number, lang:string) {
  return new Date(stamp*1000).toLocaleString(lang.replace("_","-"),{
    month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",
  });
}
