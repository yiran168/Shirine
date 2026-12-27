import type { getDb } from "./index";
import {
  PRESET_POSTS,
  PRESET_MOMENTS,
  PRESET_ALBUMS,
  PRESET_FRIENDS,
} from "./seed-data";
import { ensureD1Schema } from "./migrate";
import { indexPublicText } from "../core/post-search";
import { defaultSiteConfig } from "../core/config/defaults";

export const PRESET_PAGES = [
  {
    slug: "about",
    title: "关于",
    content: `# 关于 Shirine (About Shirine)

欢迎来到 **Shirine**（白音）— 基于 Material 3 Expressive (M3E) 设计规范的唯美二次元个人博客。

::github{repo="yiran168/Shirine"}

## ✦ 设计理念 (Design & Philosophy)

- **Dynamic Chromatic Spell**: 全动态色彩体系，完美自适应深浅色模式与个性色彩。
- **Seamless Shell Navigation**: 全站持久化应用壳与平滑页面过渡，音乐持续播放不中断。
- **Rich Story Grimoire**: 支持丰富 Markdown/MDX 扩展、KaTeX 公式与自适应图文混排。
- **Zero Extra Burden**: 极致性能与零额外负担架构。

## ✦ 友链申请 (Friend Links Application)

本站欢迎符合条件的博主与开发者交换友情链接！申请前请先添加本站链接：

### 本站信息：
- **站点名称**：Shirine
- **站点地址**：https://github.com/yiran168/Shirine
- **站点头像**：/assets/images/demo-avatar.webp
- **站点描述**：The rain remembers what the sky forgot to say.

### 申请要求：
1. 网站支持 HTTPS 访问，内容积极健康，无违法违规信息；
2. 网站保持稳定更新（建议有原创技术、生活或二次元相关博文）；
3. 申请前请先添加本站友链；
4. 申请入口：可直接前往 [友链页面](/friends/) 点击「申请友链」按钮提交，管理员审核后即可在前台展示。`,
  },
];

export async function seedPresetData(
  db: ReturnType<typeof getDb>,
  overwrite = false,
  d1?: D1Database
) {
  const conn=d1 ?? db.$client;
  await ensureD1Schema(conn);
  const owner=await conn.prepare("SELECT id FROM users WHERE role='superadmin' ORDER BY id LIMIT 1").first<{id:number}>();
  const uid=owner?.id ?? null;
  const summary={posts:0,moments:0,albums:0,photos:0,friends:0,pages:0};
  const writes:D1PreparedStatement[]=[];
  const counted=new Map<number,keyof typeof summary>();
  function add(statement:D1PreparedStatement,kind?:keyof typeof summary) {
    if (kind) counted.set(writes.length,kind);
    writes.push(statement);
  }

  // Column names and tables come exclusively from the fixed definitions
  // below. All values, including preset rich text, use bound parameters.
  function preset(table:"friends"|"moments"|"albums"|"posts"|"pages", key:string, row:Record<string,string|number|null>) {
    const fields=Object.keys(row);
    const changes=overwrite ? fields.filter(field=>field!==key && field!=="created_at")
      .map(field=>`"${field}"=excluded."${field}"`) : [];
    changes.push("uid=coalesce(uid,excluded.uid)","updated_at=unixepoch()");
    const guard = overwrite ? [] : ["uid IS NULL AND excluded.uid IS NOT NULL"];
    if (table !== "friends") {
      guard.push(`NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='${table.slice(0,-1)}' AND target_id=${table}.id)`);
    }
    const sql=`INSERT INTO ${table} (${fields.map(k=>'"'+k+'"').join(",")},uid)
      VALUES (${fields.map(()=>"?").join(",")},?)
      ON CONFLICT("${key}") DO UPDATE SET ${changes.join(",")}
      ${guard.length ? "WHERE "+guard.join(" AND ") : ""}`;
    add(conn.prepare(sql).bind(...Object.values(row),uid),table);
  }
  for (const f of PRESET_FRIENDS) {
    preset("friends","url",{url:f.url,name:f.name,desc:f.desc,avatar:f.avatar,accepted:f.accepted,sort_order:f.sortOrder});
  }
  for (const m of PRESET_MOMENTS) {
    preset("moments","content",{
      content:m.content,location:m.location,mood:m.mood,images:JSON.stringify(m.images),tags:JSON.stringify(m.tags),
      pinned:m.pinned,created_at:Math.floor(m.createdAt/1000),
    });
  }
  for (const a of PRESET_ALBUMS) {
    const values={slug:a.slug,title:a.title,description:a.description,cover:a.cover,layout:a.layout,columns:a.columns,
      tags:JSON.stringify(a.tags),hidden:a.hidden,permission_type:a.permissionType,required_points:a.requiredPoints,draft:a.draft};
    if (overwrite) {
      preset("albums","slug",values);
      add(conn.prepare("DELETE FROM album_photos WHERE album_id=(SELECT id FROM albums WHERE slug=?) AND changes()>0").bind(a.slug));
    } else {
      // Only add photos to an album created in this batch. Claiming an
      // unowned album must not repopulate photos that its editor removed.
      add(conn.prepare(`INSERT INTO albums(slug,title,description,cover,layout,columns,tags,hidden,permission_type,required_points,draft,uid)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO NOTHING`).bind(...Object.values(values),uid),"albums");
    }
    // A single SELECT processes even large photo sets with three parameters.
    add(conn.prepare(`INSERT INTO album_photos(album_id,url,alt,title,description,tags,sort_order)
      SELECT a.id,json_extract(p.value,'$.url'),json_extract(p.value,'$.alt'),json_extract(p.value,'$.title'),
        json_extract(p.value,'$.description'),json_extract(p.value,'$.tags'),json_extract(p.value,'$.sortOrder')
      FROM albums a, json_each(?) p WHERE a.slug=? AND (?=1 OR changes()>0)
      AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='album' AND target_id=a.id)
      ON CONFLICT(album_id,url) DO UPDATE SET alt=excluded.alt,title=excluded.title,description=excluded.description,
        tags=excluded.tags,sort_order=excluded.sort_order`).bind(JSON.stringify(a.photos),a.slug,Number(overwrite)),"photos");
    if (!overwrite && uid!=null) add(conn.prepare(`UPDATE albums SET uid=?,updated_at=unixepoch()
      WHERE slug=? AND uid IS NULL AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='album' AND target_id=albums.id)`).bind(uid,a.slug),"albums");
  }
  for (const p of PRESET_POSTS) {
    preset("posts","slug",{
      slug:p.slug,alias:p.alias??null,permalink:p.permalink??null,title:p.title,description:p.description,content:p.content,
      image:p.image,category:p.category,tags:JSON.stringify(p.tags),lang:p.lang||"zh_CN",pinned:p.pinned,draft:p.draft,
      comment_enabled:p.commentEnabled,permission_type:p.permissionType,required_points:p.requiredPoints,
      encrypted:p.encrypted||0,password:p.password||"",password_hint:p.passwordHint||"",hide_home_content:p.hideHomeContent??1,
      created_at:Math.floor(p.createdAt/1000),
    });
    if (!p.draft && !p.encrypted && !p.password && p.permissionType==="public") add(indexPublicText(conn,p.slug,p.content));
  }
  for (const page of PRESET_PAGES) {
    preset("pages","slug",{slug:page.slug,title:page.title,content:page.content,draft:0});
  }
  for (const [key,value] of Object.entries(defaultSiteConfig)) {
    add(conn.prepare(`INSERT INTO site_configs(key,value) VALUES (?,?)
      ON CONFLICT(key) DO ${overwrite?"UPDATE SET value=excluded.value,updated_at=unixepoch()":"NOTHING"}`)
      .bind(key,JSON.stringify(value)));
  }
  // D1 commits the entire seed or rolls it back. One network call avoids
  // two round trips per preset and does not charge one subrequest per row.
  const results=await conn.batch(writes);
  for (const [index,kind] of counted) {
    const changes=results[index].meta.changes;
    // A post update can also invalidate its search row via a trigger.
    summary[kind]+=kind==="photos" ? changes : Number(changes>0);
  }
  return summary;
}
