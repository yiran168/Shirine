import { afterEach, beforeEach, expect, test } from "bun:test";
import { archivePosts, postPage, postPagePath, sortedCounts, summarizePosts } from "../../client/src/utils/post-index";
import { cardPage } from "../../client/src/services/render-plan";
import { activeCategoryUrl, archiveFilter, getCategoryUrl, getPostUrl } from "../../client/src/utils/url-utils";
import { collectWindows } from "../../client/src/utils/content-window";
import { TestEnvironment } from "../helpers/test-env";

const published = new Date("2026-04-05T23:30:00Z");
const data = { title: "A story", category: " Journal ", published, tags: ["🌷", "A"], words: 12 };

test("archive islands accept only public labels, dates and a resolved URL, including old and local rows", () => {
  const post = { id: "source", data: {
    ...data, alias: "small-story", password: "local-private", image: "/api/blob/uploads/private.webp",
    description: "not for the archive", passwordHint: "hint", permissionType: "password", isUnlocked: false,
  } };
  const custom = { ...post, data: { ...post.data, permalink: "/read/notes/", category: null } };
  const rows = [post, custom, { ...post, data: { ...post.data, title:"Hidden", draft:true } }];
  expect(archivePosts(rows.map(p => ({ ...p, url: getPostUrl(p) })))).toEqual([
    { href: "/posts/small-story/", title: data.title, category: "Journal", date:"2026-04-05", tags:data.tags },
    { href: "/read/notes/", title: data.title, category: "", date:"2026-04-05", tags:data.tags },
  ]);
  expect(post.data.password).toBe("local-private");
  expect(archivePosts([])).toEqual([]);
});

test("sidebar facets and counters share published entries, preserve local word fallbacks and handle unusual labels", () => {
  const updated = new Date("2026-11-08T21:00:00Z");
  const local = { data: { ...data, category: " ", words: undefined, tags: ["__proto__", "A"] } };
  const summary = summarizePosts([
    { data }, local, { data: { ...data, updated, tags: ["A"], category: "Journal", words: 0 } },
    { data: { ...data, draft:true, words: 123456, tags: ["secret"], category:"hidden" } },
  ]);
  expect(summary.posts).toBe(3);
  expect(summary.taggedPosts).toBe(3);
  expect(summarizePosts([{data}, {data:{...data,tags:[]}}]).taggedPosts).toBe(1);
  expect(summary.words).toBe(12);
  expect(summary.earliest).toBe(+published);
  expect(summary.latest).toBe(+updated);
  expect(summary.missingWords).toEqual([local]);
  expect(sortedCounts(summary.categories)).toEqual([{ name:"", count:1 }, { name:"Journal", count:2 }]);
  expect(summary.tags).toEqual(new Map([["🌷",1], ["A",3], ["__proto__",1]]));
  expect(summarizePosts([])).toMatchObject({ posts:0, words:0, latest:0, missingWords:[] });
});

test("archive parameters filter before hydration and use the exact canonical category address", () => {
  const rows = ["风景", "风景随笔", "未分类", "", "a & b", "__proto__"].map((category, i) => ({
    url:"/entry/" + i, data:{...data,category,tags:i % 2 ? ["one"] : ["one","a & b"]},
  }));
  const filter = (s:string) => archivePosts(rows, archiveFilter(new URLSearchParams(s))).map(row=>row.href);
  expect(filter("category=风景")).toEqual(["/entry/0"]);
  expect(filter("category=未分类")).toEqual(["/entry/2"]);
  expect(filter("uncategorized=true")).toEqual(["/entry/3"]);
  expect(filter("tag=a+%26+b")).toEqual(["/entry/0","/entry/2","/entry/4"]);
  expect(filter("tag=a+%26+b&category=风景随笔")).toEqual([]);
  expect(filter("category=__proto__")).toEqual(["/entry/5"]);
  const selected = (path:string) => activeCategoryUrl(new URL(path,"https://shirine.example"));
  expect(selected("/archive?category=a+%26+b")).toBe(getCategoryUrl("a & b"));
  expect(selected("/archive/?uncategorized=true")).toBe(getCategoryUrl(null));
  expect(selected("/archive/?tag=tag")).toBe("/archive/");
  expect(selected("/archive/?category=未分类")).not.toBe(getCategoryUrl(null));
  expect(selected("/?category=风景")).toBe("/");
  expect(selected("/search/?category=风景")).toBe("");
  expect(selected("/archive/?category=风景")).not.toBe(getCategoryUrl("风景随笔"));
});

test("card and pagination consumers choose a consistent view and canonical first page", () => {
  for (const path of ["/", "/?lang=ja", "/page/2/", "/page/69", "/rss", "/atom/"]) {
    const details = cardPage(new Request("https://shirine.example" + path), 8);
    expect(details).toEqual({ number:Number(path.match(/\d+/)?.[0] || 1),size:/rss|atom/.test(path) ? 6 : 8 });
  }
  for (const path of ["/archive/", "/categories/", "/rss.xml", "/posts/rss", "/pages/123/", "/moment/", "/page/news/"]) {
    expect(cardPage(new Request("https://shirine.example" + path), 8)).toBeNull();
  }
  const posts = Object.freeze([1, 2, 3, 4, 5]);
  expect(postPage([], 8)).toEqual({ data:[], currentPage:1, lastPage:1 });
  expect(postPage(posts, 2, 1)).toEqual({ data:[1, 2], currentPage:1, lastPage:3 });
  expect(postPage(posts, 2, 2)).toEqual({ data:[3, 4], currentPage:2, lastPage:3 });
  expect(postPage(posts, 2, 1000)).toEqual({ data:[5], currentPage:3, lastPage:3 });
  expect(postPage(posts, 0, 0).data).toEqual(posts);
  expect(postPagePath(1)).toBe("/");
  expect(postPagePath(2)).toBe("/page/2/");
});

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());
const directory = "/api/posts?public=1&view=metadata&window=1&projection=directory";

test("anonymous directory and cards agree on visibility, dates, order, word counts and taxonomy for all sessions", async () => {
  const admin = await env.createSuperadmin();
  const member = await env.createUser("visitor");
  env.d1.sqlite.exec(`
    INSERT INTO posts (slug,title,category,tags,pinned,draft,permission_type,content,created_at)
    VALUES ('latest','Latest','Notes','["sky"," sky ",null]',0,0,'public','A B 云',200),
      ('pinned','First','','[]',1,0,'login_required','login-only-text',100),
      ('draft','Secret','','[]',1,1,'public','draft-body',300),
      ('points','Gated','','[]',0,0,'points_required','purchased-body',110),
      ('locked','Locked','','[]',0,0,'password','password-body',130);
    UPDATE posts SET image='/api/blob/uploads/secret.jpg',description='hidden-description',password_hint='secret-hint';
    UPDATE posts SET alias='a-new-address',permalink='journal/notes' WHERE slug='latest';
    UPDATE posts SET password='private-password', encrypted=1 WHERE slug='locked';
  `);
  const cards = (await env.requestJson(directory.split("&projection")[0])).data.data;
  const keys = ["alias","category","createdAt","id","permalink","pinned","slug","tags","title","updatedAt","words"].sort();
  const expected = cards.map((row: Record<string, unknown>) => Object.fromEntries(keys.map(k => [k, row[k]])));
  for (const cookie of ["", member.cookie, admin.cookie]) {
    const response = await env.requestJson(directory, { headers:{ cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.data.data).toEqual(expected);
    expect(response.data.data.map((row:{ slug:string }) => row.slug)).toEqual(["pinned", "latest", "locked", "points"]);
    expect(response.data.data[1]).toMatchObject({ words:3, tags:["sky"], alias:"a-new-address", permalink:"journal/notes" });
    expect(response.data.nextOffset).toBeNull();
    expect(JSON.stringify(response.data)).not.toMatch(/private-password|secret-hint|draft-body|hidden-description|api\/blob/);
  }
  const filtered = await env.requestJson(directory + "&category=Notes");
  expect(filtered.data.data).toHaveLength(1);
  expect(filtered.data.data[0].isUnlocked).toBe(true);
  const staff = await env.requestJson(directory.replace("public=1", "public=0"), { headers:{cookie:admin.cookie} });
  expect(staff.data.data).toHaveLength(5);
  expect(staff.data.data[0].commentCount).toBe(0);
});

test("public directory windows stay bounded and never select unused media and body data", async () => {
  env.d1.sqlite.exec(`
    WITH RECURSIVE items(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM items WHERE n < 505)
    INSERT INTO posts(slug,title,description,image,content,created_at)
    SELECT 'note-'||n,'Entry '||n,printf('%06000d',n),'/api/blob/uploads/'||n||'.webp','text',n FROM items;
  `);
  const statements: string[] = [];
  const prepare = env.env.DB.prepare.bind(env.env.DB);
  env.env.DB.prepare = sql => { statements.push(sql); return prepare(sql); };
  const offsets: number[] = [];
  const result = await collectWindows(async offset => {
    offsets.push(offset);
    return (await env.requestJson(directory + "&offset=" + offset)).data;
  });
  expect(offsets).toEqual([0,500]);
  expect(result?.data).toHaveLength(505);
  expect(result?.data[0].slug).toBe("note-505");
  expect(result?.data.at(-1).slug).toBe("note-1");
  expect(statements.join(" ")).not.toMatch(/image|password|cover_source|preview|description|post_unlocks|editor_drafts/i);
  expect(statements.join(" ")).toContain("word_count");
  statements.length = 0;
  const compact = await collectWindows(async offset =>
    (await env.requestJson(directory + "&words=0&offset=" + offset)).data);
  expect(compact?.data).toHaveLength(505);
  expect(compact?.data).toEqual(result?.data.map(({ words: _words, ...rest }) => rest));
  expect(statements.join(" ")).not.toMatch(/content|word_count|image|description|post_unlocks/i);
  expect(env.peakD1Queries).toBe(1);
});

const cardWindow = "/api/posts?public=1&view=metadata&window=1&projection=cards";

test("only visible cards receive summaries, cover grants and receipts, matched by ID even at equal timestamps", async () => {
  const staff = await env.createSuperadmin();
  const member = await env.createUser("card-reader");
  const db = env.d1.sqlite;
  db.exec(`
    INSERT INTO posts(slug,title,content,image,description,created_at,permission_type,pinned,draft) VALUES
      ('a','A','a b','/open.webp','Visible A',200,'public',0,0),
      ('b','B','secret','/member.webp','Member B',200,'login_required',0,0),
      ('c','C','secret','/points.webp','Purchased C',200,'points_required',0,0),
      ('d','D','secret','/password.webp','Password D',200,'password',0,0),
      ('e','E','secret','/other.webp','Outside this page',200,'points_required',0,0),
      ('pin','Pinned','pinned','/pin.webp','Pinned text',100,'public',1,0),
      ('draft','Draft','hidden','/draft.webp','Draft text',300,'public',1,1);
    UPDATE posts SET password='never-send-this', encrypted=1 WHERE slug='d';
  `);
  db.query("INSERT INTO post_unlocks(user_id,post_id,points_spent) VALUES(?,3,1)").run(member.id);
  for (const cookie of ["",member.cookie,staff.cookie]) {
    const headers = { cookie };
    const old = await env.requestJson(cardWindow.split("&projection")[0],{headers});
    const response = await env.requestJson(cardWindow+"&cardStart=1&cardSize=4",{headers});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const { cards, data, nextOffset } = response.data;
    expect(nextOffset).toBeNull();
    expect(data).toHaveLength(6);
    expect(data).toEqual((await env.requestJson(directory)).data.data);
    expect(cards).toEqual(old.data.data.filter((row:{id:number})=>row.id<5));
    expect(cards.filter((row:{image:string})=>row.image).map((row:{slug:string})=>row.slug).sort())
      .toEqual(!cookie ? ["a"] : cookie===member.cookie ? ["a","b","c"] : ["a","b","c","d"]);
    expect(JSON.stringify(response.data)).not.toMatch(/never-send-this|Draft text|Pinned text|Outside this page|other.webp/);
    if (!cookie) expect(JSON.stringify(response.data)).not.toMatch(/member.webp|points.webp|password.webp/);
    const partial = (await env.requestJson(cardWindow+"&cardStart=1&cardSize=4&words=0",{headers})).data;
    expect(partial.cards).toEqual(cards);
    expect(partial.data.every((row:object)=>!("words" in row))).toBe(true);
  }
  const preview = (await env.requestJson(cardWindow+"&cardStart=0&cardSize=1")).data;
  expect(preview.cards.map((row:{slug:string})=>row.slug)).toEqual(["pin"]);
  const none = (await env.requestJson(cardWindow+"&cardStart=100&cardSize=8")).data;
  expect(none.cards).toEqual([]);
  expect(none.data).toEqual(preview.data);
  const small = (await env.requestJson(cardWindow+"&cardStart=0&cardSize=8")).data;
  expect(small).toEqual((await env.requestJson(cardWindow.split("&projection")[0])).data);
  for (const suffix of ["","&cardStart=-1&cardSize=8","&cardStart=0&cardSize=51","&cardStart=10&cardSize=0"]) {
    expect((await env.requestJson(cardWindow+suffix)).status).toBe(400);
  }
  for (const suffix of ["&category=Empty","&search=Visible","&tag=Empty"]) {
    expect((await env.requestJson(cardWindow+suffix)).data.cards).toBeUndefined();
  }
  expect(env.peakD1Queries).toBeLessThan(12);
});

test("a card page crossing window boundaries returns only the matching images and does no off-page preview work", async () => {
  env.d1.sqlite.exec(`
    WITH RECURSIVE items(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM items WHERE n < 505)
    INSERT INTO posts(slug,title,description,image,content,created_at)
    SELECT 'note-'||n,'Entry '||n,'Caption '||n,'/image-'||n||'.webp','word',n FROM items;
  `);
  const statements: string[] = [];
  const prepare = env.env.DB.prepare.bind(env.env.DB);
  env.env.DB.prepare = statement => { statements.push(statement); return prepare(statement); };
  const cards: number[] = [];
  const result = await collectWindows(async offset => {
    const res = await env.requestJson(cardWindow+"&cardStart=496&cardSize=8&offset="+offset);
    expect(res.status).toBe(200);
    cards.push(...res.data.cards.map((row:{id:number})=>row.id));
    return res.data;
  });
  expect(result?.data).toHaveLength(505);
  expect(cards).toEqual([9,8,7,6,5,4,3,2]);
  expect(JSON.stringify(result?.data)).not.toMatch(/webp|Caption/);
  statements.length = 0;
  const first = (await env.requestJson(cardWindow+"&cardStart=504&cardSize=8&words=0&offset=0")).data;
  expect(first.cards).toEqual([]);
  expect(first.data).toHaveLength(500);
  expect(statements.join(" ")).not.toMatch(/content|word_count|cover_source|preview|post_unlocks/i);
  expect(env.peakD1Queries).toBe(2);
});

test("directory and card windows measure UTF-8 bytes, skip unused descriptions and terminate at the real last row", async () => {
  const insert = env.d1.sqlite.query("INSERT INTO posts(slug,title,description,content,created_at) VALUES (?,?,?,?,?)");
  const huge = "花".repeat(455_000);
  for (let i=0;i<5;i++) insert.run("wide-"+i,"Article "+i,huge,"text",i);
  const ids = (rows: {id:number}[]) => rows.map(row => row.id);
  const read = async (path:string) => {
    const offsets:number[]=[];
    const result = await collectWindows(async offset => {
      offsets.push(offset);
      const res = await env.requestJson(path+"&offset="+offset);
      expect(res.status).toBe(200);
      expect(res.data.data.every((row:{words:number})=>row.words===4)).toBe(true);
      return res.data;
    });
    expect(ids(result!.data)).toEqual([5,4,3,2,1]);
    return offsets;
  };
  expect(await read(directory)).toEqual([0]);
  expect(await read(cardWindow+"&cardStart=1&cardSize=2")).toEqual([0,1,2,3,4]);
  env.d1.sqlite.exec("UPDATE posts SET title=description,description=''");
  expect(await read(directory)).toEqual([0,1,2,3,4]);
  const empty = (await env.requestJson(directory+"&offset=5")).data;
  expect(empty).toEqual({success:true,data:[],nextOffset:null});
});
