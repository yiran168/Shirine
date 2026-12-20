import { expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { postFormFrom, reviewDetails, widensAudience } from "../../client/src/utils/post-review";

const sample = { title:"星光", content:"visible", image:"/test.png", permissionType:"public", id:1 };
test("review excludes secrets, detects removed access gates and changed member-only blocks", () => {
  const open = postFormFrom(sample);
  const restricted = postFormFrom({ ...sample, password:"never echo", requiresPassword:true });
  expect(restricted.password).toBe("");
  expect(widensAudience(restricted,open)).toBe(true);
  expect(widensAudience(open,restricted)).toBe(false);
  expect(widensAudience(restricted,{ ...open,draft:true })).toBe(false);
  const paid = { ...open, permissionType:"points_required", requiredPoints:30 };
  expect(widensAudience(paid,{...paid,requiredPoints:10})).toBe(true);
  expect(widensAudience(paid,{...paid,permissionType:"login_required"})).toBe(true);
  expect(widensAudience(paid,{...paid,requiredPoints:31})).toBe(false);
  const login = { ...open,content:"visible\n::: login\nprivate\n:::" };
  expect(widensAudience(login,{...login,content:login.content.replace("private","updated")})).toBe(false);
  expect(widensAudience(login,{...login,content:"visible\nprivate"})).toBe(true);
  expect(widensAudience({...open,content:"~~~\n::: login\n~~~"},open)).toBe(false);
  const details = reviewDetails({...restricted,password:"secret",tags:"夏， 秋,夏"});
  expect(details.tags).toBe("夏, 秋");
  expect(details.passwordChanged).toBe(true);
  expect(JSON.stringify(details)).not.toContain("secret");
});
test("only a working copy owner sees a metadata marker and simultaneous changes block publication",async()=>{
  const env = new TestEnvironment();
  try {
    const a = await env.createSuperadmin(), b = await env.createSuperadmin("other");
    const post = await env.createPost({title:"orig",content:"published",slug:"review-me"});
    const api=(suffix:string, cookie=a.cookie, body?:unknown)=>env.requestJson("/api/"+suffix,{
      method:body?"PUT":"GET",headers:{Cookie:cookie,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined
    });
    const list = async (cookie:string)=>(await api("posts?view=metadata",cookie)).data.data.find((p:any)=>p.id===post.id);
    const privateDoc = "content-for-me-alone";
    const slot="admin/editor/draft/"+post.id;
    const saved=await api(slot,a.cookie,{version:"",document:{content:privateDoc}});
    expect(saved.status).toBe(200);
    expect((await list(a.cookie)).unpublishedChanges).toBe(true);
    expect(JSON.stringify(await list(a.cookie))).not.toContain(privateDoc);
    expect((await list(b.cookie)).unpublishedChanges).toBeUndefined();
    expect((await list("")).unpublishedChanges).toBeUndefined();
    const unchanged=await api(slot,a.cookie,{version:saved.data.version,document:{content:"published",title:"orig"}});
    expect(unchanged.status).toBe(200);
    expect((await list(a.cookie)).unpublishedChanges).toBeUndefined();
    const record = "posts/"+post.id;
    const first=(await api(record)).data.data;
    expect((await api(record,b.cookie,{content:"concurrent",editToken:first.editToken})).status).toBe(200);
    const stale=await api(record,a.cookie,{content:"old",editToken:first.editToken});
    expect(stale.status).toBe(409);
    expect((await api(record)).data.data.content).toBe("concurrent");
    expect((await list(a.cookie)).unpublishedChanges).toBe(true);
  } finally { env.close(); }
});
