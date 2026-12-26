import { appearanceFields, sameAppearance, type Appearance } from "../../../../shared/appearance-presets";
import type { ConfigDb } from "./store";

export const previousKey="appearance_previous_v1";

export function siteAppearance(site: Record<string,unknown>): Appearance {
  return appearanceFields({
    themeHue: (site.themeColor as {hue?:unknown})?.hue,
    topAppBarAlign: (site.topAppBar as {contentAlign?:unknown})?.contentAlign,
    liquidGlassMode: site.liquidGlassMode,
    cursorEffect: site.cursorEffect,
    readingLayout: site.readingLayout,
  });
}

export class AppearanceConflict extends Error {
  constructor(readonly current: Appearance) {super("站点外观已更新");}
}

// Keep the previous published values in a private row, in the same transaction
// as the site write. A lost compare-and-write must not move the restore point.
export async function writeAppearance(db: ConfigDb, previous:string|undefined, value:string, before:Appearance, after:Appearance) {
  const conn=db.$client;
  const write=previous===undefined
    ? conn.prepare("INSERT OR IGNORE INTO site_configs(key,value,updated_at) VALUES('site',?,unixepoch())").bind(value)
    : conn.prepare("UPDATE site_configs SET value=?,updated_at=unixepoch() WHERE key='site' AND value=?").bind(value,previous);
  if (sameAppearance(before,after)) return !!(await write.run()).meta.changes;
  const [written]=await conn.batch([write,
    conn.prepare(`INSERT INTO system_configs(key,value,updated_at)
      SELECT ?,?,unixepoch() WHERE changes()=1
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
      .bind(previousKey,JSON.stringify(before)),
  ]);
  return !!written.meta.changes;
}
