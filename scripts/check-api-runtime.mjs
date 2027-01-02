// Run the built API in the pinned Workers runtime with an isolated D1 database.
// All egress is handled locally. No real credentials, messages or provider calls.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { migrationStatements } from "./d1-statement-check.mjs";

const require = createRequire(import.meta.url);
const { unstable_readConfig } = require("wrangler");
const { Miniflare, Response } = createRequire(require.resolve("wrangler"))("miniflare");
const server = join(import.meta.dirname, "..", "server");
const config = unstable_readConfig({ config: join(server, "wrangler.jsonc") });
const worker = readFileSync(join(server, "dist", "index.js"), "utf8");
const schema = readFileSync(join(server, "src", "db", "schema.sql"), "utf8");
const site = "https://shirine.example";
const sample = { title:"Reading notes", description:"One book", content:"A short review.", tags:["Memo"], category:"Books" };
const email = [], calls = [], unexpected = [];
let redirect = false, audio;
async function outbound(req) {
  const {hostname,pathname} = new URL(req.url);
  calls.push(hostname);
  if (redirect && hostname !== "blocked.example") {
    return new Response(null,{status:307,headers:{location:"https://blocked.example/destination"}});
  }
  switch (hostname) {
    case "ai.example":
      if (pathname === "/v1/models") return Response.json({data:[{id:"qa-model"}]});
      if (pathname === "/v1/chat/completions") {
        const messages = (await req.json()).messages;
        const result = messages[0].content.startsWith("Classify") ? {reason:"spam",confidence:96} : sample;
        return Response.json({
          choices:[{message:{content:JSON.stringify(result)},finish_reason:"stop"}],
        });
      }
      break;
    case "api.resend.com":
      email.push((await req.json()).to[0]);
      return Response.json({id:"accepted"});
    case "sms.yunpian.com": return Response.json({code:0,sid:1});
    case "github.com": return Response.json({access_token:"qa-local-token"});
    case "api.github.com": return Response.json({id:809,login:"demo"});
    case "challenges.cloudflare.com": return Response.json({success:true});
    case "api.i-meto.com": return new Response("[00:01]Sample");
    case "s3.storage.example":
      if (req.headers.has("authorization") && !req.headers.has("cookie")) {
        if (req.method === "PUT") {
          audio = new Uint8Array(await req.arrayBuffer());
          return new Response(null);
        }
        if (req.method === "GET") return new Response("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
      }
      break;
  }
  unexpected.push(hostname);
  return new Response(null,{status:502});
}

const setupToken = randomUUID();
const createRuntime = (bindings = {}) => new Miniflare({
  host:"127.0.0.1", cf:false, logRequests:false,
  workers:[{
    config:{
      name:"shirine-api-test",
      compatibilityDate:config.compatibility_date, compatibilityFlags:config.compatibility_flags,
      manifest:{mainModule:"index.js",modules:{"index.js":{type:"esm",contents:worker}}},
      env:{
        DB:{type:"d1",name:"shirine-api-test"}, STORAGE:{type:"r2",name:"shirine-api-test"},
        JWT_SECRET:{type:"text",value:randomUUID()}, ENVIRONMENT:{type:"text",value:"production"},
        SETUP_TOKEN:{type:"text",value:setupToken},
        CF_TURNSTILE_SECRET:{type:"text",value:"test-only"},
        ...bindings,
      },
    },
    dev:{ outboundService:{type:"fetcher",handler:outbound} },
  }],
});
function apiClient(runtime, activeCookie = () => "") {
  return async (path, body, method = body ? "POST" : "GET", status = 200, session = activeCookie(), reader) => {
    const response = await runtime.dispatchFetch(site + "/api/" + path, {
      method, headers:{
        "content-type":"application/json",origin:site,cookie:session,"X-Shirine-Session":"cookie",
        ...(reader === undefined ? {} : { "X-Shirine-Reader": String(reader) }),
      },
      body:body && JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status,status,path.split("?")[0] + " " + response.status + " " + (data.error || ""));
    return {data, cookie:response.headers.get("set-cookie")?.split(";")[0]};
  };
}

// Run the deployed-secret path on a separate fresh D1. Only this local
// Worker ever sees the randomly generated test deployment password.
async function checkManagedLogin() {
  const username = "QA_owner", password = "@" + randomUUID();
  const runtime = createRuntime({
    ADMIN_USERNAME:{type:"text",value:username},
    ADMIN_PASSWORD:{type:"text",value:password},
  });
  try {
    const api = apiClient(runtime);
    const db = await runtime.getD1Database("DB");
    await db.batch(migrationStatements(schema).map(sql => db.prepare(sql)));
    await db.prepare("INSERT INTO system_configs(key,value) VALUES('turnstile',?)")
      .bind(JSON.stringify({enabled:true})).run();
    const login = (name, secret, status = 200) =>
      api("auth/login",{username:name,password:secret,turnstileToken:"demo"},"POST",status);
    await api("auth/setup/admin",{setupToken, username, password},"POST",403);
    await api("auth/login",{username,password},"POST",400);
    assert.equal((await login(username, randomUUID(), 401)).cookie, undefined);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM users").first("n"), 0);
    const first = await login(username, password);
    assert.ok(first.cookie && !first.data.token);
    assert.equal(first.data.user.role, "superadmin");
    assert.equal(await db.prepare("SELECT completed FROM setup_state WHERE id=1").first("completed"), 1);
    await db.prepare("DELETE FROM posts").run();
    const second = await login(" " + username.toUpperCase() + " ", password);
    assert.equal(second.data.user.id, first.data.user.id);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM posts").first("n"), 0);
    await api("auth/me",undefined,"GET",200,first.cookie);
    await api("admin/workbench/status",undefined,"GET",200,second.cookie);
    await api("auth/logout",{},"POST",200,second.cookie);
    await api("auth/me",undefined,"GET",401,second.cookie);
    assert.deepEqual(calls.splice(0), Array(3).fill("challenges.cloudflare.com"));
    console.log("Deployment administrator passed local Turnstile, sign-in and session checks.");
  } finally {
    await runtime.dispose();
  }
}

await checkManagedLogin();
async function checkEditions({ db, api, read, save, runtime, cookie, account, bucket }) {
  // Exercise triggers, changes() across a D1 batch and the deployed scheduled
  // entry point. These semantics are not covered by a SQLite stand-in.
  const editions = "admin/editions/";
  const firstDraft = await db.prepare("INSERT INTO posts(title,slug,content,draft) VALUES(?,?,?,1) RETURNING id")
    .bind("On time","on-time","A test post with an [internal link](/posts/photo-1/)").first();
  const drafts = (await read(editions+"schedule")).data;
  const draft = drafts.find(d=>d.kind==="post" && d.id===firstDraft.id);
  assert.ok(draft);
  const check = (await api(editions+"check",{...draft,stored:true})).data.data;
  assert.equal(check.links,1);
  const dueAt = Math.floor(Date.now()/1000)+90;
  await save(editions+"schedule",{...draft,dueAt});
  const service = await runtime.getWorker();
  await service.scheduled({scheduledTime:dueAt*1000,cron:"* * * * *"});
  const state = () => db.prepare("SELECT draft FROM posts WHERE id=?").bind(firstDraft.id).first("draft");
  assert.equal(await state(),0);
  assert.ok((await read(editions+"health")).data.some(item=>item.id===firstDraft.id));
  assert.equal((await api("posts/"+firstDraft.id,undefined,"DELETE")).data.inTrash,true);
  const item = (await read(editions+"trash")).data.find(d=>d.id===firstDraft.id && d.kind==="post");
  assert.ok(item);
  await api(editions+"trash/restore",item);
  assert.equal(await state(),1);
  const {records} = (await read(editions+"backup?kind=post&after="+(firstDraft.id-1))).data;
  assert.equal(records[0].id,firstDraft.id);
  const preview = (await api(editions+"backup/preview",{version:1,records})).data;
  assert.equal(preview.data.items[0].status,"existing");
  await api(editions+"backup?kind=post",undefined,"GET",403,account);

  const imported = {
    ...records[0], id:firstDraft.id+807,
    record:{...records[0].record,slug:"imported-note",title:"Imported note",image:"/api/blob/imported-photo.jpg"},
  };
  const plan = (await api(editions+"backup/preview",{version:1,records:[imported]})).data.data.items[0];
  assert.equal(plan.status,"ready");
  const restore = () => api(editions+"backup/restore",{version:1,item:imported,ticket:plan.ticket});
  assert.equal((await restore()).data.data.status,"restored");
  assert.equal((await restore()).data.data.status,"existing");
  const recreated = await db.prepare(`SELECT draft,title,content,policy FROM posts p
    JOIN discussion_threads t ON t.post_id=p.id WHERE p.id=?`).bind(imported.id).first();
  assert.deepEqual(recreated,{draft:1,title:imported.record.title,content:imported.record.content,policy:imported.policy});
  assert.equal(await db.prepare("SELECT count(*) n FROM change_journal WHERE action='import' AND kind='post' AND target_id=?")
    .bind(imported.id).first("n"),1);

  // Simulate a disconnected client and a lost final response. Use a silent
  // fixture large enough to drive FixedLengthStream and an actual local R2.
  const part = 4 * 1024 * 1024;
  const chunks = [Buffer.alloc(part),Buffer.alloc(part),Buffer.alloc(part/2+64)];
  chunks[0].write("RIFF0000WAVE");
  const uploadPath = "upload/resume";
  const manifest = {
    name:"silence.wav",type:"audio/wav",storage:"r2",ticket:randomUUID(),
    size:chunks.reduce((n,b)=>n+b.length,0),
    hashes:chunks.map(bytes=>createHash("sha256").update(bytes).digest("hex")),
  };
  const session = (await api(uploadPath,manifest)).data;
  const base = uploadPath+"/"+session.id+"/";
  for (const i of [1,0,2]) {
    const sent = await runtime.dispatchFetch(site+"/api/"+base+i,{
      method:"POST",headers:{cookie,origin:site,"content-type":"application/octet-stream"},body:chunks[i],
    });
    assert.equal(sent.status,200,(await sent.json()).error);
    if (i===1) assert.equal((await api(uploadPath,manifest)).data.received,2);
  }
  const receipt = (await api(base+"finish",{})).data;
  assert.equal((await api(uploadPath,manifest)).data.key,receipt.key);
  const stored = await bucket.get(receipt.key);
  assert.equal(stored.size,manifest.size);
  assert.ok(Buffer.from(await stored.arrayBuffer()).equals(Buffer.concat(chunks)));
  // Use Workers D1 and R2 for the in-flight schedule guard and cursor query.
  const affected = await db.prepare("INSERT INTO posts(title,slug,content,draft) VALUES(?,?,?,1) RETURNING id")
    .bind("Scheduled audio","scheduled-audio","[audio](/api/blob/"+receipt.key+")").first();
  const audioDraft = (await read(editions+"schedule")).data.find(r=>r.kind==="post" && r.id===affected.id);
  const key = encodeURIComponent(receipt.key);
  const before = (await read("upload/references?key="+key)).report;
  await save(editions+"schedule",{...audioDraft,dueAt:dueAt+3600});
  const remove = (revision, status) => api("upload/"+key+"?confirmedReferences="+revision,undefined,"DELETE",status);
  const current = (await remove(before.revision,409)).data.report;
  assert.equal(current.scheduled,1);
  assert.ok(await bucket.head(receipt.key));
  await remove(current.revision,200);
  assert.equal(await bucket.head(receipt.key),null);
  assert.equal(await db.prepare("SELECT issue FROM publication_schedule WHERE kind='post' AND target_id=?")
    .bind(affected.id).first("issue"),"media");
  await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<32)
    INSERT INTO moments(content,draft,updated_at) SELECT 'page-test-'||i,1,12345 FROM n`).run();
  const page = await read(editions+"schedule");
  assert.equal(page.data.length,30);
  const tail = await read(editions+"schedule?cursor="+encodeURIComponent(page.nextCursor));
  const all = [...page.data,...tail.data].filter(row=>row.kind==="moment" && row.title.startsWith("page-test-"));
  assert.equal(new Set(all.map(row=>row.id)).size,32);
  console.log("Schedule continuation, stale media confirmation and affected publication holds verified");
  console.log("Scheduled publication, trash, archive checks and resumable R2 upload verified");
}

const runtime = createRuntime();
let cookie = "";
const api = apiClient(runtime, () => cookie);
try {
  const db = await runtime.getD1Database("DB");
  const execute = statements => db.batch(statements.map(sql => db.prepare(sql)));
  await execute(migrationStatements(schema));
  cookie = (await api("auth/setup/admin",{setupToken,username:"QA_worker",password:randomUUID()})).cookie;
  assert.ok(cookie);
  const read = async path => (await api(path)).data;
  const save = (path,body) => api(path,body,"PUT");
  // Verify settings on workerd as well as the unit-test D1 adapter.
  {
    const health = "signals/control";
    const before = (await read(health)).config;
    const maintenance = { ...before, maintenance:true, performance:true };
    await save(health,{previous:before,config:maintenance});
    await api(health,{previous:before,config:before},"PUT",409);
    assert.equal((await read("config/system")).data.maintenance,true);
    assert.equal((await read("config/reader")).data.system.maintenance,true);
    assert.equal((await read("config/site?view=layout")).policy.maintenance,true);
    await save(health,{previous:maintenance,config:before});
    assert.ok(!(await read("config/system")).data.maintenance);
    for (const path of ["admin/ops", "admin/studio", "admin/editions/desk/items", "admin/library"]) {
      assert.equal((await read(path)).success,true,path);
      await api(path,undefined,"GET",401,"");
    }
  }
  const ai = "admin/workbench";
  assert.equal((await read(ai + "/status")).data.policy.enabled,false);
  await save("config/system",{aiApiUrl:"https://ai.example/v1",aiApiKey:"test-only",aiModel:"qa-model",aiEnabled:true});
  assert.deepEqual((await api("admin/ai/models",{})).data.models,["qa-model"]);
  await save(ai + "/rules",{
    mode:"confirm",version:0,enabled:true,comments:false,articles:false,members:false,
    threshold:95,dailyLimit:50,model:"qa-model",origin:"https://ai.example",
  });
  const postCount = () => db.prepare("SELECT count(*) AS n FROM posts").first("n");
  const initialCount = await postCount();
  const publicRoute = "config/reader?stats=1&section=anime";
  const policies = {inMenu:false, pages:Object.fromEntries(["default","en","zh_CN","zh_TW","ja"]
    .map(lang=>[lang,{terms:lang==="default" ? 7701 : 0,privacy:lang==="en" ? 7702 : 0}]))};
  await execute([
    "INSERT INTO pages(id,slug,title,content) VALUES(7701,'policy-test','Policy','policy-secret-body'), (7702,'empty-policy','Incomplete','   ')",
    "INSERT OR REPLACE INTO system_configs(key,value) VALUES('legalPages','" + JSON.stringify(policies) + "')",
  ]);
  const reader = (await api(publicRoute,undefined,"GET",200,"")).data.data;
  assert.equal(reader.version,1);
  assert.deepEqual(reader.layout,(await read("config/site?view=layout&section=anime")).data);
  assert.deepEqual(reader.system,(await read("config/system")).data);
  assert.deepEqual(reader.navigation,(await read("pages?view=navigation")).data);
  assert.equal(reader.momentCount,(await read("moments?view=count")).total);
  assert.equal(JSON.stringify(reader).includes("test-only"),false);
  assert.equal(JSON.stringify(reader).includes("ai.example"),false);
  assert.deepEqual(reader.system.legalLinks,{default:{terms:"policy-test"}});
  assert.doesNotMatch(JSON.stringify(reader),/policy-secret-body|empty-policy/);
  assert.ok(reader.navigation.every(page=>page.slug!=="policy-test"));
  await execute(["DELETE FROM system_configs WHERE key='legalPages'","DELETE FROM pages WHERE id IN (7701,7702)"]);
  assert.equal((await read("config/reader")).data.momentCount,undefined);
  await api("config/reader?section=system",undefined,"GET",400);
  console.log("Public reader snapshot and single-purpose reads agree on D1.");
  await execute([
    "INSERT INTO posts(slug,title,content,description,image,draft) VALUES ('index-sample','A title','hello world','omit me','unused.webp',0),('hidden-sample','Draft','hidden','','',1)",
  ]);
  const directory = (await read("posts?view=metadata&public=1&window=1&projection=directory")).data;
  const directoryRow = directory.find(post => post.slug==="index-sample");
  assert.equal(directoryRow.words,10);
  assert.deepEqual(Object.keys(directoryRow).sort(),
    ["alias","category","createdAt","id","permalink","pinned","slug","tags","title","updatedAt","words"]);
  assert.ok(!directory.some(post=>post.slug==="hidden-sample"));
  await execute(["INSERT INTO posts(slug,title,content,description,image,draft,pinned,permission_type) VALUES ('card-sample','Restricted','private-body','Brief','locked.webp',0,1,'login_required')"]);
  const firstCard = "posts?view=metadata&public=1&window=1&projection=cards&cardStart=0&cardSize=1&words=0";
  const guestCard = (await api(firstCard,undefined,"GET",200,"")).data;
  assert.deepEqual(guestCard.cards.map(post=>post.slug),["card-sample"]);
  assert.equal(guestCard.cards[0].isUnlocked,false);
  assert.equal(guestCard.cards[0].words,12);
  assert.doesNotMatch(JSON.stringify(guestCard),/locked.webp|private-body|unused.webp|omit me|hidden-sample/);
  assert.ok(guestCard.data.every(row=>!("words" in row) && !("isUnlocked" in row)));
  const adminCard = await read(firstCard);
  assert.deepEqual(adminCard.data,guestCard.data);
  assert.equal(adminCard.cards[0].isUnlocked,true);
  assert.equal(adminCard.cards[0].image,"locked.webp");
  await execute(["DELETE FROM posts WHERE slug IN ('index-sample','hidden-sample','card-sample')"]);
  console.log("D1 directory excludes unneeded fields and drafts for staff and readers.");
  const requestId = randomUUID();
  const job = (await api(ai + "/jobs",{
    kind:"article",prompt:"Write reading notes",publish:true,version:1,requestId,direct:false,
  })).data.data.job;
  assert.equal(job.state,"ready");
  assert.ok(job.preparedAt>=job.createdAt);
  assert.equal((await read(ai+"/progress/"+requestId)).data.task.id,job.id);
  const draft = (await read(ai + "/jobs/" + job.id)).data;
  assert.equal(draft.article.category,sample.category);
  assert.deepEqual(draft.article.tags,sample.tags);
  assert.equal(await postCount(),initialCount);

  const channel = {
    id:"photos",name:"S3",provider:"custom",endpoint:"https://s3.storage.example",bucket:"blog-photos",
    region:"us-east-1",pathStyle:true,enabled:true,accessKeyId:"demo",secretAccessKey:"local-only",
  };
  await save("storage",{channel,defaultId:"r2"});
  await api("storage/photos/test",{});
  const bytes = new TextEncoder().encode("OggS0123456789abcdefghijk");
  const uploaded = await runtime.dispatchFetch(site + "/api/upload", {
    method:"POST",headers:{
      cookie,origin:site,"Content-Type":"audio/ogg","X-Shirine-Size":String(bytes.length),
      "X-Shirine-Storage":channel.id,"X-Shirine-Filename":"sample.ogg",
    },body:bytes,
  });
  const upload = await uploaded.json();
  assert.equal(uploaded.status,200,upload.error);
  assert.ok(upload.key.startsWith("_storage/photos/"));
  assert.deepEqual(audio,bytes);
  assert.equal((await read("music/lyrics?server=netease&id=123")).lyrics,"[00:01]Sample");

  const oauth = await read("auth/oauth/settings");
  oauth.origin = site;
  Object.assign(oauth.providers.find(p => p.id === "github"),{
    enabled:true,clientId:"qa-app",secret:"test-only",
  });
  await save("auth/oauth/settings",oauth);
  const flow = await api("auth/oauth/github/start",{returnTo:"/posts/"},"POST",200,"");
  const state = new URL(flow.data.url).searchParams.get("state");
  assert.ok(flow.cookie && state);
  const callback = await runtime.dispatchFetch(site + "/api/auth/oauth/github/callback?state=" + state + "&code=test",{
    headers:{cookie:flow.cookie},
  });
  assert.equal(callback.status,200);
  assert.ok((await callback.text()).includes("location.replace("));
  assert.equal(await db.prepare("SELECT count(*) AS n FROM oauth_accounts WHERE provider='github'").first("n"),1);

  // Exercise changes() and the bound receipt query against actual local workerd D1.
  const account = callback.headers.get("set-cookie")?.match(/shirine_token=[^;,\s]+/)?.[0];
  assert.ok(account, "Expected a reader session from the simulated OAuth callback");
  await execute([
    "UPDATE users SET points=10 WHERE id=(SELECT user_id FROM oauth_accounts WHERE provider='github')",
    "INSERT INTO posts(id,slug,title,content,permission_type,required_points) VALUES(9011,'receipt','reader','body','points_required',6)",
    "INSERT INTO albums(id,title,permission_type,required_points) VALUES(9011,'album','points_required',4)",
  ]);
  const viewerId = (await api("reading/state", undefined, "GET", 200, account)).data.userId;
  assert.ok(Number.isSafeInteger(viewerId) && viewerId > 0);
  const staleLedger = await api("reading/account/ledger", undefined, "GET", 409, account, viewerId + 1);
  assert.equal(staleLedger.data.data, undefined);
  for (const [collection, cost, balance] of [["posts",6,4],["albums",4,0]]) {
    const action = collection + "/9011/unlock?by=id&cost=";
    const wrongReader = await api(action + cost, {}, "POST", 409, account, viewerId + 1);
    assert.equal(wrongReader.data.code, "ACCESS_CHANGED");
    const stale = await api(action + (cost + 1), {}, "POST", 409, account);
    assert.equal(stale.data.code, "ACCESS_CHANGED");
    const buy = () => api(action + cost, {}, "POST", 200, account, viewerId);
    const first = await buy();
    assert.equal(first.data.remainingPoints, balance);
    const second = await buy();
    assert.ok(first.data.isUnlocked && second.data.isUnlocked);
    const detail = await api(collection + "/9011", undefined, "GET", 200, account);
    assert.equal(detail.data.data.isPurchased, true);
  }
  const receipts = await db.prepare(
    "SELECT amount, balance_after FROM point_transactions WHERE target_id=9011 ORDER BY id"
  ).all();
  assert.deepEqual(receipts.results, [{amount:-6, balance_after:4},{amount:-4, balance_after:0}]);

  await save("auth/email/settings",{
    enabled:true,provider:"resend",region:"us",notificationsEnabled:true,
    recipientDaily:5,ipHourly:10,totalDaily:100,sender:"test@example.com",apiKey:"local-only",
  });
  const sms = await read("auth/sms/settings");
  sms.provider = "yunpian";
  sms.enabled = true;
  sms.providers.find(p => p.id === sms.provider).values = {apiKey:"test-only",message:"Code {{code}}"};
  await save("auth/sms/settings",sms);
  await db.prepare("INSERT OR REPLACE INTO system_configs(key,value) VALUES('turnstile',?)")
    .bind(JSON.stringify({enabled:true,siteKey:"test-only",commentsEnabled:false})).run();
  await api("auth/email/send",{email:"demo@example.com"},"POST",400,"");
  assert.equal(email.length,0);
  await api("auth/email/send",{email:"demo@example.com",turnstileToken:"demo"},"POST",200,"");
  await api("auth/sms/send",{phone:"13800138000",turnstileToken:"demo"},"POST",200,"");
  assert.deepEqual(email,["demo@example.com"]);
  assert.equal(calls.filter(host => host === "challenges.cloudflare.com").length,2);
  assert.ok(calls.includes("sms.yunpian.com"));

  // An approval can publish up to 30 replies at once. Check real D1 changes(),
  // per-message claims and quota updates before leaving the Worker.
  await execute([
    "INSERT INTO posts(id,slug,title,content) VALUES(901,'local-post','title','body')",
    "INSERT INTO discussion_threads(key,post_id) VALUES('post:901',901)",
    `WITH RECURSIVE i(n) AS (SELECT 1001 UNION ALL SELECT n+1 FROM i WHERE n<1030)
      INSERT INTO users(id,username,email,password_hash,salt)
      SELECT n,'reader'||n,n||'@example.com','fixture','local' FROM i`,
    "INSERT INTO verified_emails(user_id,email) SELECT id,email FROM users WHERE id BETWEEN 1001 AND 1030",
    "INSERT INTO notification_preferences(user_id,replies) SELECT id,1 FROM users WHERE id BETWEEN 1001 AND 1030",
    `INSERT INTO discussion_comments(id,thread_key,user_id,content)
      SELECT id,'post:901',id,'parent' FROM users WHERE id BETWEEN 1001 AND 1030`,
    `INSERT INTO discussion_queue(id,thread_key,parent_id,content)
      SELECT id,'post:901',id,'reply' FROM users WHERE id BETWEEN 1001 AND 1030`,
  ]);
  // Use a partially read queue to verify the mapping of queue IDs to live
  // IDs across a full D1 batch, including a duplicate approval request.
  const inbox = "discussions/moderation";
  const group = (await read(inbox + "/groups?view=unread")).data.find(item=>item.target==="post:901");
  assert.equal(group.unread,60);
  assert.equal(group.pending,30);
  const receipt = await save(inbox + "/read",{scope:group.target,published:group.lastPublished,pending:1017});
  assert.equal(receipt.data.data.unread,13);
  const advice = (await api(ai + "/review-pending",{version:1,target:group.target,through:group.lastPending})).data.data;
  assert.equal(advice.targetId,1030);
  assert.equal(advice.state,"ready");
  for (const view of ["sources","unread","pending"]) {
    const list=await read(inbox + "/groups?view=" + view);
    const flagged=list.data.find(item=>item.target===group.target);
    assert.equal(flagged.flagged,1);
    assert.equal(flagged.unread,13);
  }
  const reviewStats = await read(inbox + "/summary?target=post:901");
  assert.deepEqual(reviewStats.review,{eligible:29,flagged:1});
  const flaggedGroups = await read(inbox + "/groups?view=pending&focus=flagged");
  assert.equal(flaggedGroups.data.find(item=>item.target===group.target).pending,1);
  const focused = focus=>read(inbox + "?view=pending&target=post:901&focus=" + focus);
  assert.deepEqual((await focused("flagged")).data.map(item=>item.id),[1030]);
  assert.equal((await focused("unread")).data.length,13);
  const queued = await read(inbox + "?view=pending&target=post:901");
  assert.equal(queued.data[0].aiReason,"spam");
  assert.equal(queued.data[0].aiConfidence,96);
  assert.equal(queued.data.length,30);
  const approve = () => api("discussions/moderation/batch",{action:"approve",ids:Array.from({length:30},(_,i) => 1001+i)});
  assert.equal((await approve()).data.affected,30);
  assert.equal((await approve()).data.affected,0);
  const counts = await read(inbox + "/summary?target=post:901");
  assert.equal(counts.thread.pending,0);
  assert.deepEqual(counts.review,{eligible:0,flagged:0});
  assert.equal((await read(inbox + "?view=published&target=post:901&focus=unread")).data.length,13);
  assert.equal((await read(inbox + "/groups")).data.find(item=>item.target===group.target).flagged,0);
  assert.equal(counts.thread.published,60);
  assert.equal(counts.thread.unreadPublished,13);
  assert.equal(counts.badge.unread,13);
  const approved = (await read(inbox + "?view=published&target=post:901")).data;
  assert.equal(approved.length,30);
  for (const row of approved) assert.equal(row.unread,row.parentId>1017);
  assert.equal(await db.prepare("SELECT state FROM workbench_jobs WHERE kind='queue' AND target_id=1030").first("state"),"canceled");
  await save(inbox + "/read",{scope:"*",published:counts.badge.published,pending:counts.badge.pending});
  assert.equal((await read(inbox + "/badge")).data.unread,0);
  const until = Date.now()+10000;
  while (email.length < 31 && Date.now() < until) await new Promise(resolve => setTimeout(resolve,25));
  assert.equal(email.length,31);
  assert.equal(new Set(email).size,31);
  assert.equal(await db.prepare("SELECT sum(attempts) AS n FROM sms_rate_limits WHERE bucket LIKE 'notice-total:%'").first("n"),30);

  // Exercise the deployed Worker and real D1 batch semantics, in addition
  // to the database doubles used by the faster boundary tests.
  const health = (await read("admin/deployment")).data;
  assert.equal(health.database,"ok");
  assert.equal(health.r2,"ok");
  assert.equal(health.s3,"unchecked");
  assert.equal(health.enabled,1);
  await api("admin/deployment",undefined,"GET",403,account);

  const postList = () => read("admin/writing/posts").then(result => result.data.find(row => row.id === 901));
  const editPost = () => read("admin/editor/document/post/901").then(result => result.data);
  for (const path of ["admin/writing/posts", "admin/writing/moments", "admin/editor/labels/post",
      "admin/editor/labels/moment", "admin/editor/document/post/901", "admin/editor/document/moment/1",
      "admin/editions/schedule", "admin/editions/backup?kind=moment", "storage", "upload?storage=r2"]) {
    await api(path, undefined, "GET", 401, "");
    await api(path, undefined, "GET", 403, account);
    await api(path, undefined, "GET", 409, cookie, "guest");
  }
  for (const [path, method] of [["check", "POST"], ["schedule", "PUT"], ["backup/restore", "POST"]]) {
    const rejected = await api("admin/editions/" + path, {}, method, 409, cookie, "guest");
    assert.equal(rejected.data.code, "ACCESS_CHANGED");
  }
  const entry = await postList();
  assert.equal(entry.slug, "local-post");
  assert.deepEqual(await read("admin/writing/posts?item=901"),
    { success: true, item: 901, data:[entry], before:null });
  for (const key of ["content", "description", "password", "editToken", "image"]) assert.ok(!(key in entry));
  const { editToken, content } = await editPost();
  assert.ok(editToken);
  assert.equal(editToken, (await read("posts/901")).data.editToken);
  assert.equal(content, "body");
  const review = "admin/editor/reviews/901";
  const document = { ...sample, tags:"Memo",image:"",coverFocus:"50% 50%",content:"Reviewed body" };
  const firstVersion = (await save(review,{editToken,version:"",document})).data.version;
  const owner = (await read(review)).reviewers.find(candidate=>candidate.owner);
  assert.ok(owner);
  const version = (await api(review+"/assign",{version:firstVersion,reviewerId:owner.id})).data.version;
  assert.notEqual(version,firstVersion);
  assert.equal((await read("admin/stats?activity=1")).overview.inbox.assigned,1);
  assert.equal((await read("posts/901")).data.reviewTask,"assigned");
  assert.equal((await postList()).reviewTask,"assigned");
  assert.equal((await editPost()).reviewTask,"assigned");
  await api(review+"/approve",{editToken,version:firstVersion},"POST",409);
  assert.ok(version);
  assert.equal((await read("posts/901")).data.content,"body");
  await api(review+"/approve",{editToken,version});
  assert.equal((await read("posts/901")).data.content,document.content);
  assert.equal((await editPost()).content, document.content);
  assert.equal((await postList()).reviewTask, undefined);
  assert.deepEqual((await editPost()).tags, sample.tags);
  const labels = (await read("admin/editor/labels/post")).data;
  assert.ok(labels.categories.includes("Books"));
  assert.ok(labels.tags.length > 0 && labels.tags.length <= 12);
  assert.equal(new Set(labels.tags).size, labels.tags.length);
  await api("posts/901?result=receipt", { editToken, content }, "PUT", 409);
  console.log("Isolated writing lists, account checks and review revisions verified");
  assert.equal((await read("admin/stats?activity=1")).overview.inbox.assigned,0);
  await api(review+"/approve",{editToken,version},"POST",409);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM post_revisions WHERE post_id=901").first("n"),1);

  await save("admin/performance",{enabled:true});
  await api("discussions/post:901/read",{},"POST",200,"");
  const performance = (await read("admin/performance?order=reads&range=7")).data;
  assert.equal(performance.rows[0].target,"post:901");
  assert.equal(performance.rows[0].reads,1);
  assert.equal(performance.rows[0].comments,60);
  await save("admin/performance",{enabled:false});
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM content_reads").first("n"),0);

  const applied = (await api(ai + "/jobs/" + job.id + "/approve",{})).data.data.job;
  assert.equal(applied.published,true);
  const history = (await read(ai+"/jobs/"+job.id)).data;
  assert.deepEqual(history.effect,{field:"publication",title:sample.title,category:sample.category,tags:sample.tags,after:"publish"});
  assert.deepEqual((await read(ai + "/jobs?view=undo&kind=article")).data.items.map(item=>item.id),[job.id]);
  const reversal = ai + "/jobs/" + job.id + "/undo";
  await api(reversal,{confirm:true});
  await api(reversal,{confirm:true},"POST",409);
  assert.equal(await db.prepare("SELECT draft FROM posts WHERE id=?").bind(applied.targetId).first("draft"),1);
  assert.equal(await db.prepare("SELECT count(*) n FROM post_public_text WHERE post_id=?").bind(applied.targetId).first("n"),0);

  const preset={themeHue:285,liquidGlassMode:"liquid",topAppBarAlign:"left",
    readingLayout:{gap:20,radius:24,opacity:85,primary:["music","profile","announcement","categories","tags"],secondary:null},
    cursorEffect:{enabled:true,style:"stars",intensity:35}};
  await save("config/appearance",{action:"save",name:"Dusk",settings:preset});
  await save("config/site",preset);
  const snapshots=await read("config/appearance");
  assert.equal(snapshots.previous.themeHue,240);
  assert.deepEqual(snapshots.presets[0].settings,preset);
  await save("config/site",{...snapshots.previous,previousAppearance:preset});
  assert.deepEqual((await read("config/appearance")).previous,preset);
  await api("config/appearance",undefined,"GET",403,account);

  // A multipart upload feeds several R2 writes, each guarded by its own
  // content revision. The stale post must not receive a file or a revision.
  const original="uploads/replace.png";
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wS8AAAAASUVORK5CYII=","base64");
  const bucket=await runtime.getR2Bucket("STORAGE");
  await bucket.put(original,png);
  await execute([1,2,3,4].map(n=>"INSERT INTO posts(title,slug,content,image) VALUES('Image','photo-"+n+"','body','/api/blob/uploads/replace.png')"));
  const refs=(await read("upload/replacement?key="+encodeURIComponent(original))).targets;
  assert.equal(refs.length,4);
  await db.prepare("UPDATE posts SET title='Edited' WHERE id=?").bind(refs[1].id).run();
  const form=new FormData();
  form.set("storage","r2");
  form.set("file",new Blob([png],{type:"image/png"}),"demo.png");
  form.set("original",original);
  form.set("references",JSON.stringify(refs.map(({kind,id,revision})=>({kind,id,revision}))));
  // Serialize through the host Request. Miniflare may use a different
  // implementation of FormData than the Node process running this check.
  const multipart=new Request(site,{method:"POST",body:form});
  const batch=await runtime.dispatchFetch(site+"/api/upload/replacement",{
    method:"POST",headers:{cookie,origin:site,"content-type":multipart.headers.get("content-type")},body:await multipart.arrayBuffer(),
  });
  const replaced=await batch.json();
  assert.equal(batch.status,200,replaced.error);
  assert.deepEqual(replaced.results.map(item=>item.status),["updated","changed","updated","updated"]);
  const images=await db.prepare("SELECT image FROM posts WHERE slug LIKE 'photo-%'").all();
  assert.equal(new Set(images.results.map(item=>item.image)).size,4);
  assert.equal((await bucket.list()).objects.filter(item=>item.key.startsWith("uploads/")).length,4);
  for (const {image} of images.results) {
    const copy=await bucket.get(image.slice("/api/blob/".length));
    assert.deepEqual(Buffer.from(await copy.arrayBuffer()),png);
  }

  await checkEditions({ db, api, read, save, runtime, cookie, account, bucket });

  // A redirect from a provider must never forward an access key or verification form.
  redirect = true;
  await api("admin/ai/models",{},"POST",502);
  await api("storage/photos/test",{},"POST",503);
  await api("auth/email/send",{email:"test2@example.com",turnstileToken:"demo"},"POST",400,"");
  assert.ok(!calls.includes("blocked.example"));
  assert.deepEqual(unexpected,[]);
  console.log("Cloudflare API runtime passed on local D1 and simulated providers.");
} finally {
  await runtime.dispose();
}
