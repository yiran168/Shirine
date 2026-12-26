import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { isWorkKind } from "../../../shared/workbench";
import { AIInputError } from "../core/ai-config";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { positiveId } from "../core/positive-id";
import { requireAdmin } from "../core/middleware";
import { undo } from "../core/workbench-undo";
import { approve, cancel, restore } from "../core/workbench-actions";
import { expireJobs, overview, setRules, WorkError } from "../core/workbench-data";
import { candidates, detail, jobs } from "../core/workbench-records";
import { progress, requestJob, reviewPending } from "../core/workbench";

export const workbenchRouter=new Hono<{Bindings:Env;Variables:Variables}>();
workbenchRouter.use("*",requireAdmin);
workbenchRouter.use("*",async(c,next) => {
  c.header("Cache-Control","private, no-store");
  if (c.req.method!=="GET") {
    if (c.req.header("Sec-Fetch-Site")==="cross-site")
      return c.json({success:false,code:"forbidden"},403);
    if (c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase()!=="application/json")
      return c.json({success:false,code:"invalid"},415);
  }
  await next();
});
workbenchRouter.onError((error,c) => {
  if (error instanceof WorkError) return c.json({success:false,code:error.code},error.status);
  if (error instanceof AIInputError) return c.json({success:false,code:"configure"},409);
  return c.json({success:false,code:"unavailable"},503);
});

const object = (value: unknown) => {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new WorkError("invalid");
  return value as Record<string,unknown>;
};
const idOf = (value: string) => {
  const id=positiveId(value);
  if (!id) throw new WorkError("invalid");
  return id;
};

workbenchRouter.get("/status",async c=>{
  await expireJobs(c.env.DB);
  return c.json({success:true,data:await overview(c.env)});
});
workbenchRouter.put("/rules",async c=>{
  await setRules(c.env,c.get("user")!,object(await c.req.json().catch(()=>null)));
  return c.json({success:true,data:await overview(c.env)});
});
workbenchRouter.get("/targets",async c=>{
  const kind=c.req.query("kind");
  if (!isWorkKind(kind)) throw new WorkError("invalid");
  const input=c.req.query("before");
  const page=await candidates(c.env.DB,kind,c.req.query("q")?.trim() || "",input?idOf(input):Number.MAX_SAFE_INTEGER);
  return c.json({success:true,data:page});
});
workbenchRouter.get("/progress/:requestId",async c=>{
  return c.json({success:true,data:await progress(c.env.DB,c.get("user")!,c.req.param("requestId"))});
});
workbenchRouter.get("/jobs",async c=>{
  const before=c.req.query("before");
  const view=c.req.query("view") || "all";
  if (!["all","trash","ready","failed","undo","running"].includes(view)) throw new WorkError("invalid");
  const kind=c.req.query("kind");
  if (kind!==undefined && !isWorkKind(kind)) throw new WorkError("invalid");
  return c.json({success:true,data:await jobs(c.env.DB,view,before?idOf(before):Number.MAX_SAFE_INTEGER,kind)});
});
workbenchRouter.get("/jobs/:id",async c=>{
  return c.json({success:true,data:await detail(c.env.DB,idOf(c.req.param("id")))});
});
workbenchRouter.post("/review-pending",authAttemptBudget(120,60,"review-pending"),async c=>{
  const data=await reviewPending(c.env,c.get("user")!,object(await c.req.json().catch(()=>null)));
  return c.json({success:true,data});
});
workbenchRouter.post("/jobs",authAttemptBudget(20,60,"workbench"),async c=>{
  const id=await requestJob(c.env,c.get("user")!,object(await c.req.json().catch(()=>null)));
  return c.json({success:true,data:await detail(c.env.DB,id)});
});
workbenchRouter.post("/jobs/:id/:action",async c=>{
  const id=idOf(c.req.param("id"));
  const action=c.req.param("action");
  const actor=c.get("user")!;
  const db=c.env.DB;
  if (action==="undo") {
    if (object(await c.req.json().catch(()=>null)).confirm!==true) throw new WorkError("invalid");
    await undo(db,actor,id);
  } else if (action==="restore") await restore(db,actor,id);
  else if (action==="cancel") await cancel(db,actor,id);
  else if (action==="approve" || action==="draft") await approve(db,actor,id,action==="draft");
  else throw new WorkError("invalid");
  return c.json({success:true,data:await detail(db,id)});
});
