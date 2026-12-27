import type { Env } from "../types";
import { sweepUploads } from "./upload-session";
import { expireTrash, publishDue } from "./content-lifecycle";
import { incidentMail, readBot, sendBotText, validBot } from "./notifications";

const descriptions = {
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
