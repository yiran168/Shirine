import type { Env } from "../types";
import { sweepUploads } from "./upload-session";
import { expireTrash, publishDue } from "./content-lifecycle";
import { incidentMail, readBot, sendBotText, validBot } from "./notifications";

import { captureCloud } from "./cloud-metrics";
import { scheduledStudio } from "./studio";
import { checkFriend } from "./friend-check";
import { dueDeskJobs, rotateScan } from "./desk";
const descriptions = {
  usage:"Cloudflare 用量已达到设置的提醒值，请查看系统任务面板。",
  upload: "上传未完成，请检查存储桶的写入权限和剩余空间。",
  storage: "存储桶连接异常，请在媒体库检查连接和配置。",
  schedule: "定时发布失败，请在排期中检查草稿和操作人员权限。",
  maintenance: "定期清理未完成，请检查服务配置和数据库状态。",
};
export const incidentBotKey = "incident_bot_v1";

// Only staff-generated events can initiate outbound messages. Never include
// request details, provider error text, hostnames or object keys.
export async function reportIncident(env: Env, category: keyof typeof descriptions) {
  const db = env.DB;
  const [, claim] = await db.batch([
    db
      .prepare(
        `INSERT INTO site_incidents(category,count,last_at) VALUES(?,1,unixepoch())
      ON CONFLICT(category) DO UPDATE SET count=count+1,last_at=unixepoch()`,
      )
      .bind(category),
    db
      .prepare(
        `UPDATE site_incidents SET sent_at=unixepoch(),delivery='sending'
      WHERE category=? AND sent_at<=unixepoch()-1800`,
      )
      .bind(category),
  ]);
  if (!claim.meta.changes) return;
  const text = "Shirine · " + descriptions[category];
  const [mail, bot] = await db.batch([
    db.prepare("SELECT 1 FROM incident_mail LIMIT 1"),
    db.prepare("SELECT 1 FROM system_configs WHERE key=? AND value='1'").bind(incidentBotKey),
  ]);
  const tasks: Promise<boolean>[] = [];
  if (mail.results.length) tasks.push(incidentMail(env, "incident:" + category + ":" + crypto.randomUUID(), text));
  if (bot.results.length)
    tasks.push(
      (async () => {
        const settings = await readBot(env);
        if (!validBot(settings.hook)) return false;
        await sendBotText(env, settings, text);
        return true;
      })(),
    );
  const sent = await Promise.allSettled(tasks);
  const status = !sent.length
    ? "local"
    : sent.every(result => result.status === "fulfilled" && result.value)
      ? "sent"
      : "failed";
  await db.prepare("UPDATE site_incidents SET delivery=? WHERE category=?").bind(status, category).run();
}

export async function scheduledMaintenance(env: Env, dispatchTime: number) {
  const now = Math.floor(dispatchTime / 1000);
  try {
    const { failed } = await publishDue(env.DB, now);
    if (failed) await reportIncident(env, "schedule");
  } catch {
    await reportIncident(env, "schedule").catch(() => {});
    throw new Error("Publication check failed");
  }
  const minute = new Date(dispatchTime).getUTCMinutes();
  try {
    await dueDeskJobs(env.DB,now);
    if(minute===27&&await captureCloud(env))await reportIncident(env,"usage");
    if(minute===23)await scheduledStudio(env,now);
    if(minute%5===2)await rotateScan(env);
    if(minute%5===3)await checkFriend(env);
    if(minute===17)await env.DB.prepare("DELETE FROM site_signals WHERE rowid IN (SELECT rowid FROM site_signals WHERE day<=(unixepoch()+28800)/86400-7 LIMIT 200)").run();
    if(minute===18)await env.DB.batch([
      env.DB.prepare("DELETE FROM draft_invitations WHERE expires<=unixepoch()"),
      env.DB.prepare("DELETE FROM studio_spend WHERE id IN (SELECT id FROM studio_spend WHERE created<unixepoch()-15552000 LIMIT 200)"),
      env.DB.prepare("DELETE FROM cloud_usage WHERE captured<unixepoch()-2678400"),
      env.DB.prepare("DELETE FROM factor_challenges WHERE expires<=unixepoch()"),
      env.DB.prepare("DELETE FROM login_devices WHERE expires<=unixepoch()")
    ]);
    if(minute===16)await env.DB.prepare("DELETE FROM desk_drafts WHERE rowid IN (SELECT rowid FROM desk_drafts WHERE updated<=unixepoch()-2592000 LIMIT 40)").run();
  } catch { await reportIncident(env,"maintenance"); }
  if (minute % 5 === 0) {
    try {
      if (minute === 0) await expireTrash(env.DB);
      else await sweepUploads(env);
    } catch {
      await reportIncident(env, "maintenance");
      throw new Error("Maintenance failed");
    }
  }
}
