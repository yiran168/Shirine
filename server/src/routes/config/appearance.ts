import { Hono } from "hono";
import type { Env, Variables } from "../../types";
import { getDb, schema } from "../../db";
import { previousKey } from "../../core/config/appearance";
import { updateConfigRow } from "../../core/config/store";
import { requireAdmin } from "../../core/middleware";
import { appearanceFields, appearanceLimit, validAppearance, validAppearanceName, type SavedAppearance } from "../../../../shared/appearance-presets";

export const appearanceConfig = new Hono<{Bindings:Env;Variables:Variables}>();
const keyFor=(id:number)=>"appearance_presets_v1:"+id;
const privateHeaders={"Cache-Control":"private, no-store"};
class PresetConflict extends Error {}

function savedList(value:unknown): SavedAppearance[] {
  if (value===undefined) return [];
  if (!Array.isArray(value) || value.length>appearanceLimit) throw new Error("Invalid presets");
  return value.map(item=>{
    if (!item || typeof item.id!=="string" || !validAppearanceName(item.name) || !validAppearance(item.settings))
      throw new Error("Invalid preset");
    return {id:item.id,name:item.name,settings:appearanceFields(item.settings)};
  });
}

appearanceConfig.get("/appearance",requireAdmin,async c=>{
  try {
    const key=keyFor(c.get("user")!.id);
    const {results}=await c.env.DB.prepare("SELECT key,value FROM system_configs WHERE key IN (?,?)")
      .bind(key,previousKey).all<{key:string;value:string}>();
    const data=new Map(results.map(row=>[row.key,JSON.parse(row.value)]));
    const previous=data.get(previousKey);
    return c.json({success:true,presets:savedList(data.get(key)?.items),
      previous:validAppearance(previous)?appearanceFields(previous):null},200,privateHeaders);
  } catch {
    return c.json({success:false,error:"无法读取外观方案"},503);
  }
});

appearanceConfig.put("/appearance",requireAdmin,async c=>{
  const body=await c.req.json().catch(()=>null);
  const remove=body?.action==="remove";
  if (remove ? typeof body.id!=="string" || !/^[0-9a-f-]{36}$/.test(body.id)
    : body?.action!=="save" || !validAppearanceName(body.name) || !validAppearance(body.settings)) {
    return c.json({success:false,error:"外观方案无效"},400);
  }
  const key=keyFor(c.get("user")!.id);
  const id=crypto.randomUUID();
  let presets:SavedAppearance[]=[];
  try {
    await updateConfigRow(getDb(c.env.DB),schema.systemConfigs,key,current=>{
      const items=savedList(current.items);
      if (remove) {
        presets=items.filter(item=>item.id!==body.id);
      } else {
        const name=body.name.trim();
        if (items.length>=appearanceLimit || items.some(item=>item.name===name)) throw new PresetConflict();
        presets=[{id,name,settings:appearanceFields(body.settings)},...items];
      }
      return {items:presets};
    });
    return c.json({success:true,presets},200,privateHeaders);
  } catch (error) {
    if (error instanceof PresetConflict) return c.json({success:false,code:"PRESET_CONFLICT",error:"名称重复或方案已满"},409);
    return c.json({success:false,error:"无法保存外观方案"},503);
  }
});
