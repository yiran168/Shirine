import { afterEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { canEdit, canManage, workspaceAccess, type WorkspaceAccess } from "../../shared/workspace-access";

let env: TestEnvironment;
afterEach(() => env?.close());

const request = (token: string, path: string, method = "GET", body?: object) =>
  env.requestJson("/api/" + path, {
    method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });

async function staff(level: WorkspaceAccess) {
  const member = await env.createUser("staff_" + level);
  env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access=? WHERE id=?").run(level, member.id);
  return member;
}

test("owner retains management, member data cannot grant privileges, unknown levels are read only", () => {
  expect(workspaceAccess({role:"superadmin",workspaceAccess:"read"})).toBe("manage");
  expect(workspaceAccess({role:"user",workspaceAccess:"manage"})).toBeNull();
  expect(canManage({role:"admin",workspaceAccess:"edit"})).toBe(false);
  expect(canEdit({role:"admin",workspaceAccess:"other"})).toBe(false);
  expect(canManage({role:"admin"})).toBe(false);
  expect(workspaceAccess(null)).toBeNull();
});

test("workspace reads include protected content but not credentials, manager actions stay separate", async () => {
  env = new TestEnvironment();
  const draft = await env.createPost({draft:1, password:"local-secret", encrypted:1, content:"unpublished"});
  env.env.PUBLIC_R2_URL = "https://media.example";
  env.d1.sqlite.exec("INSERT INTO friends(name,url,avatar,accepted) VALUES ('pending','https://pending.example','avatar.png',0)");
  const manager = await staff("manage");
  expect((await request(manager.token, "friends")).data.data).toHaveLength(1);
  for (const level of ["read","edit"] as const) {
    const {token} = await staff(level);
    expect((await request(token,"auth/me")).data.user.workspaceAccess).toBe(level);
    for (const path of ["admin/stats?activity=1","posts","moments","albums","pages","upload","storage",
      "discussions/moderation","discussions/moderation/summary"]) {
      expect([path,(await request(token,path)).status]).toEqual([path,200]);
    }
    expect((await request(token, "friends")).data.data).toHaveLength(0);
    const site = await request(token, "config/site");
    expect(JSON.stringify(site.data)).not.toContain("media.example");
    const post = await request(token, "posts/" + draft.id);
    expect(post.data.data.content).toBe("unpublished");
    expect(post.data.data.password).toBeUndefined();
    for (const path of ["admin/users","admin/config/site","admin/config/system/admin","config/system/admin",
      "auth/oauth/settings","auth/sms/settings","auth/email/settings","upload/references","discussions/moderation/mutes"]) {
      expect([path,(await request(token,path)).status]).toEqual([path,403]);
    }
    for (const [path,method] of [
      ["admin/users/1/points","POST"],["admin/users/1/status","PUT"],["admin/users/1/role","PUT"],
      ["admin/seed","POST"],["admin/editor/search-index","POST"],["storage","PUT"],["storage/x/test","POST"],
      ["config/site","PUT"],["config/system","PUT"],["admin/config/site","PUT"],["friends","POST"],
      ["posts/1","DELETE"],["pages/1","DELETE"],["albums/1","DELETE"],["moments/1","DELETE"],
      ["upload/sample.webp","DELETE"],["discussions/moderation/batch","POST"],["discussions/moderation/settings","PUT"],
      ["discussions/moderation/1","DELETE"],["discussions/moderation/1","PUT"],
    ]) expect([path,(await request(token,path,method,{})).status]).toEqual([path,403]);
  }
});

test("editors can publish and draft, readers cannot write even on a direct route", async () => {
  env = new TestEnvironment();
  const viewer = await staff("read");
  const editor = await staff("edit");
  const draft = await env.createPost();
  for (const [path,method] of [
    ["posts","POST"], ["posts/1","PUT"], ["moments","POST"],["moments/1","PUT"],
    ["pages","POST"],["albums","POST"],["albums/1/photos","POST"],["upload","POST"],
    ["admin/editor/draft/new","PUT"],["admin/editor/draft/new","GET"],["admin/editor/history/1","GET"],
    ["admin/ai/status","GET"],["admin/ai/generate","POST"],["discussions/post:1/policy","PUT"],
    ["discussions/post:1","POST"],
  ]) {
    const denied = await request(viewer.token,path,method,method === "GET" ? undefined : {});
    expect([path,denied.status]).toEqual([path,403]);
  }
  expect((await request(editor.token,"admin/editor/draft/new")).status).toBe(200);
  expect((await request(editor.token,"admin/ai/status")).status).toBe(200);
  const changed = await request(editor.token, "posts/" + draft.id, "PUT", {title:"Editorial title"});
  expect(changed.status).toBe(200);
  const published = await request(editor.token,"moments","POST",{ content:"A published moment" });
  expect(published.status).toBeLessThan(300);
  const comment = await request(editor.token,"discussions/post:" + draft.id, "POST", {content:"Reply"});
  expect(comment.status).toBeLessThan(300);
});

test("managers delegate read and edit, only owners grant management, changing access ends prior sessions", async () => {
  env = new TestEnvironment();
  const owner = await env.createSuperadmin();
  const manager = await staff("manage");
  const target = await env.createUser("delegated");
  const change = (token: string,id: number,role: string,level?: string,previous?: string) =>
    request(token,"admin/users/" + id + "/role","PUT",{role,workspaceAccess:level,previous});
  expect((await change(manager.token,owner.id,"admin","read")).status).toBe(403);
  expect((await change(manager.token,target.id,"admin","manage")).status).toBe(403);
  expect((await change(owner.token,target.id,"admin","unrecognized")).status).toBe(400);
  expect((await change(manager.token,target.id,"admin","read","user")).status).toBe(200);
  expect((await request(target.token,"auth/me")).status).toBe(401);
  const login = await env.requestJson("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username:target.username,password:"userpassword123"})});
  expect(login.data.user.workspaceAccess).toBe("read");
  expect((await request(login.data.token,"admin/stats")).status).toBe(200);
  expect((await change(manager.token,target.id,"admin","edit","user")).status).toBe(409);
  expect((await change(manager.token,target.id,"admin","edit","read")).status).toBe(200);
  expect((await request(login.data.token,"admin/stats")).status).toBe(401);
  expect((await change(owner.token,target.id,"admin","manage","edit")).status).toBe(200);
  expect((await change(manager.token,target.id,"user")).status).toBe(403);
  expect((await change(owner.token,target.id,"user",undefined,"manage")).status).toBe(200);
  const list = (await request(owner.token,"admin/users")).data.data;
  expect(list.find((row: any) => row.id === target.id).workspaceAccess).toBeNull();
  const account = "admin/users/" + target.id;
  for (const action of ["role","status"]) {
    expect((await request(owner.token, account + "/" + action, "PUT", [])).status).toBe(400);
  }
  expect((await request(manager.token, account + "/status", "PUT", {status:"banned"})).status).toBe(200);
  expect((await request(manager.token, account, "DELETE")).status).toBe(200);
});
