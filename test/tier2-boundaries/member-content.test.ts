import { afterEach, beforeEach, expect, test } from "bun:test";
import { hasMemberContent, memberContent } from "../../shared/member-content";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("unclosed and nested member blocks stay private, including nested Markdown containers", () => {
  const source = "公开\n::: login\n秘密\n::: login\n更深\n:::\n:::\n末尾";
  expect(memberContent(source, false)).not.toContain("秘密");
  expect(memberContent(source, false)).not.toContain("更深");
  expect(memberContent(source, true)).toContain("秘密\n更深");
  expect(memberContent(source, false)).toContain("末尾");
  expect(memberContent("开头\n::: login\n缺少结束", false)).not.toContain("缺少结束");
  expect(memberContent("开头\r::: login\r保密\r:::\r末尾", false)).not.toContain("保密");
  expect(memberContent("::: login\n```\n:::\n隐藏代码\n```\n:::\n公开", false)).not.toContain("隐藏代码");
  const nested = "公开\n:::: login\n:::tip[提示]\n隐藏提示\n:::\n提示后的私密正文\n::::\n公开末尾";
  expect(memberContent(nested, false)).not.toContain("隐藏提示");
  expect(memberContent(nested, false)).not.toContain("提示后的私密正文");
  expect(memberContent(nested, false)).toContain("公开末尾");
  expect(memberContent(nested, true)).toContain(":::tip[提示]\n隐藏提示\n:::\n提示后的私密正文");
});

test("malformed login markers cannot expose private paragraphs, covers or standalone page bodies",async()=>{
  const secret="NO_PUBLIC_EXCERPT";
  const url="/api/blob/uploads/locked-access.png";
  const content="intro\n::: LOGIN\n"+secret+"\n![]("+url+")\n:::\nend";
  const row=await env.createPost({content,description:content,image:url});
  await env.d1.prepare("INSERT INTO pages(title,slug,content) VALUES('sample','sample',?)").bind(content).run();
  for(const key of ["/posts/"+row.id,"/posts?view=cards","/posts","/pages","/pages/sample"]){
    const res=await env.requestJson("/api"+key);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.data)).not.toContain(secret);
    expect(JSON.stringify(res.data)).not.toContain("locked-access.png");
  }
  expect(memberContent(content.replace("::: LOGIN",":::login"),false)).not.toContain(secret);
  expect(memberContent(content,true)).toContain(secret);
});
test("literal examples keep their original whitespace without a false sign-in prompt", async () => {
  const example = "~~~markdown\r\n::: login\r\n演示语法\r\n:::\r\n~~~";
  expect(memberContent(example, false)).toBe(example);
  expect(hasMemberContent(example)).toBe(false);
  const post = await env.createPost({ content: example });
  const detail = await env.requestJson(`/api/posts/${post.id}`);
  expect(detail.data.data.hasMemberContent).toBeFalsy();
  expect(detail.data.data.content).toBe(example);
});

test("guest detail, aliases and list omit private fragments while members read and admins edit", async () => {
  const admin = await env.createSuperadmin();
  const user = await env.createUser();
  const source = "public\n::: login\nMEMBER_SECRET_789\n:::\nend";
  const post = await env.createPost({ content: source });
  await env.d1.prepare("UPDATE posts SET permalink=?, alias=? WHERE id=?")
    .bind("/custom/permalink", "alternate", post.id).run();
  for (const path of ["/api/posts", `/api/posts/${post.id}`, "/api/posts/custom%2Fpermalink", "/api/posts/alternate"]) {
    const guest = await env.requestJson(path);
    expect(guest.status).toBe(200);
    expect(guest.headers.get("Cache-Control")).toContain("no-store");
    expect(JSON.stringify(guest.data)).not.toContain("MEMBER_SECRET_789");
    const member = await env.requestJson(path, { headers: { Cookie: user.cookie } });
    expect(JSON.stringify(member.data)).toContain("MEMBER_SECRET_789");
    expect(JSON.stringify(member.data)).not.toContain("::: login");
  }
  const editor = await env.requestJson(`/api/posts/${post.id}`, { headers: { Cookie: admin.cookie } });
  expect(editor.data.data.content).toBe(source);
  expect((await env.requestJson("/api/posts?search=MEMBER_SECRET_789")).data.data).toHaveLength(0);
  await env.d1.prepare("UPDATE users SET session_version=session_version+1 WHERE id=?").bind(user.id).run();
  const revoked = await env.requestJson(`/api/posts/${post.id}`, { headers: { Cookie: user.cookie } });
  expect(revoked.data.data.isAuthenticated).toBe(false);
  expect(JSON.stringify(revoked.data)).not.toContain("MEMBER_SECRET_789");
});

test("a guest password grant does not unlock member-only fragments or produce URLs for hidden images", async () => {
  const source = "公开部分\n::: login\n尚未登录不可阅读\n![private](/api/blob/uploads/hidden.png)\n:::";
  const post = await env.createPost({ content: source, permissionType: "password", password: "post-password" });
  const verified = await env.requestJson(`/api/posts/${post.id}/password/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "post-password" }),
  });
  expect(verified.status).toBe(200);
  expect(verified.data.isUnlocked).toBe(true);
  expect(verified.data.hasMemberContent).toBe(true);
  expect(verified.data.content).toContain("公开部分");
  expect(verified.data.content).not.toContain("尚未登录不可阅读");
  expect(verified.data.content).not.toContain("hidden.png");
  const detail = await env.requestJson(`/api/posts/${post.id}`, { headers: { "X-Post-Grant": verified.data.grant } });
  expect(detail.data.data.isUnlocked).toBe(true);
  expect(JSON.stringify(detail.data)).not.toContain("尚未登录不可阅读");
});

test("a signed managed image URL in a member block still requires a live login", async () => {
  const user = await env.createUser();
  await env.storage.put("uploads/member.png", new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: "image/png" } });
  await env.createPost({ content: "公开\n::: login\n![secret](/api/blob/uploads/member.png)\n:::" });
  expect((await env.requestMedia("/api/blob/uploads/member.png")).status).toBe(401);
  expect((await env.requestMedia("/api/blob/uploads/member.png", { headers: { Cookie: user.cookie } })).status).toBe(200);
});

test("JSON media proxies preserve exact file bytes instead of rewriting them as a business response", async () => {
  const key = "uploads/legacy.json";
  const source = '{ "content": "/api/blob/uploads/photo.png", "author": "avatar_1" }\n';
  await env.storage.put(key, source, { httpMetadata: { contentType: "application/json" } });
  await env.createPost({ content: `[attachment](/api/blob/${key})` });
  for (const base of ["/api/blob", "/api/upload/blob"]) {
    const response = await env.requestMedia(`${base}/${key}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(source);
  }
});
