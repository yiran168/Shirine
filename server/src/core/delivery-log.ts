import type { Env } from "../types";
import type { DeliveryRow,NoticeKind,DeliveryChannel } from "../../../shared/notification-message";
import { SmsError } from "./sms-registration";

export interface Attempt {
  event:string; kind:NoticeKind; channel:DeliveryChannel; userId:number|null; destination:string;
  result:DeliveryRow["result"]; attempt:number; test:boolean; previous:number|null;
}
export type Retry = {id:number; event:string; kind:NoticeKind; channel:DeliveryChannel; userId:number|null;
  destination:string; attempt:number; test:number};
export const maxAttempts=3;
export function reason(error:unknown):Attempt["result"] {
  if (error instanceof SmsError && error.status===429) return "quota";
  if (error instanceof Error) {
    if (/^(?:TimeoutError|AbortError)$/.test(error.name)) return "timeout";
    if (error.message==="Notification rejected" || error.message==="邮件服务商未接受请求") return "rejected";
  }
  // Provider payloads, addresses, server hostnames and credentials are never logged.
  return "unconfirmed";
}

export async function logDeliveries(env:Env, rows:Attempt[]) {
  if (!rows.length) return;
  // One database round trip regardless of fan-out. Deduplication receipts
  // already exist, including for a send with an uncertain outcome.
  await env.DB.prepare(`INSERT INTO notification_deliveries
      (event,kind,channel,user_id,destination,result,attempt,test,previous)
    SELECT json_extract(value,'$.event'),json_extract(value,'$.kind'),json_extract(value,'$.channel'),
      json_extract(value,'$.userId'),json_extract(value,'$.destination'),json_extract(value,'$.result'),
      json_extract(value,'$.attempt'),json_extract(value,'$.test'),json_extract(value,'$.previous') FROM json_each(?)
    WHERE json_extract(value,'$.userId') IS NULL OR EXISTS(SELECT 1 FROM users WHERE id=json_extract(value,'$.userId'))`)
    .bind(JSON.stringify(rows)).run();
}

export async function deliveryLog(env:Env,failed:boolean,before:number) {
  const rows=await env.DB.prepare(`SELECT d.id,d.kind,d.channel,d.result,d.attempt,d.test,d.created_at createdAt,
    EXISTS(SELECT 1 FROM notification_deliveries r WHERE r.previous=d.id) retried
    FROM notification_deliveries d WHERE d.id<? AND d.created_at>unixepoch()-2592000
    ${failed?"AND d.result!='accepted' AND NOT EXISTS(SELECT 1 FROM notification_deliveries r WHERE r.previous=d.id)":""}
    ORDER BY d.id DESC LIMIT 13`).bind(before).all<DeliveryRow>();
  return {items:rows.results.slice(0,12).map(row=>({...row,test:!!row.test,retried:!!row.retried})),more:rows.results.length>12};
}

export async function retrySource(env:Env,id:number) {
  return env.DB.prepare(`SELECT id,event,kind,channel,user_id userId,destination,attempt,test FROM notification_deliveries d
    WHERE id=? AND result!='accepted' AND attempt<? AND created_at>unixepoch()-2592000
      AND NOT EXISTS(SELECT 1 FROM notification_deliveries r WHERE r.previous=d.id)`)
    .bind(id,maxAttempts).first<Retry>();
}
