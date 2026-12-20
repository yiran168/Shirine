import { expect, test } from "bun:test";
import { createTestEnv } from "../helpers/test-env";
import { moveNavigation, navigationIssue, type NavigationEntry } from "../../shared/navigation";
import { navigationWithPages } from "../../client/src/utils/nav-utils";

const initial = [
  {key:"home"}, {key:"moments"}, {key:"albums"}, {key:"group-work",name:"作品"},
  {key:"projects",group:"group-work"}, {key:"devices",group:"group-work"},
  {key:"more"}, {key:"page-life",group:"more"}, {key:"link-garden",name:"小花园",url:"https://example.test",blank:false,group:"more"},
];
test("preserves localized presets, handles drafts and new pages without duplicates",()=>{
  for (const name of ["主页","主頁","Home","ホーム"]) {
    const source = [{ pageKey:"home",name,icon:"material-symbols:home-outline-rounded" },
      {pageKey:"albums",name:"photos"}, {pageKey:"moments",name:"text"},
      {pageKey:"more",name:"extras",children:[{pageKey:"devices",name:"gear"},{pageKey:"projects",name:"work"}]}];
    const pages=[{slug:"life",title:"Life"},{slug:"new",title:"New"}];
    const links=navigationWithPages(source,pages,initial);
    expect(links.map(v=>v.pageKey)).toEqual(["home","moments","albums","group-work","more"]);
    expect(links[0]).toMatchObject({name,icon:source[0].icon});
    expect(links[3].children!.map(v=>v.pageKey)).toEqual(["projects","devices"]);
    expect(links[4].children!.map(v=>v.pageKey)).toEqual(["page-life","link-garden","page-new"]);
    expect(links[4].children![1]).toMatchObject({url:"https://example.test",external:true,newWindow:false});
    expect(navigationWithPages(source,[],initial).at(-1)?.children).toHaveLength(1);
    expect(navigationWithPages(source,pages,[])[1].pageKey).toBe("albums");
  }
});

test("reorder is immutable. Invalid or unsafe entries fail closed",()=>{
  expect(moveNavigation(initial,"albums",-1)[1].key).toBe("albums");
  expect(moveNavigation(initial,"albums","devices").find(v=>v.key==="albums")?.group).toBe("group-work");
  expect(initial[1].key).toBe("moments");
  expect(navigationIssue(initial)).toBeNull();
  expect(navigationIssue([...initial,{key:"group-one",name:"group"}])).toBe("empty");
  expect(navigationIssue([...initial,{key:"albums"}])).toBe("duplicate");
  for(const url of ["javascript:alert(1)","https://a@foo.test", "//bad.test", "data:image/x", " https://x.test"])
    expect(navigationIssue([...initial,{key:"link-more",name:"custom",url,blank:true}])).toBe("address");
});

test("only managers can set ordering, preserving concurrent site edits and rejecting withdrawn pages",async()=>{
  const env=createTestEnv();
  try {
    const manager=await env.createSuperadmin(), user=await env.createUser();
    const save=(entries:NavigationEntry[],previous:NavigationEntry[]=[],cookie=manager.cookie) =>
      env.requestJson("/api/config/navigation",{method:"PUT",headers:{Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify({entries,previous})});
    expect((await save(initial,[],user.cookie)).status).toBe(403);
    expect((await save(initial)).data.code).toBe("missing");
    env.d1.sqlite.exec("INSERT INTO pages(slug,title,content,draft) VALUES('life','Life','Text',0)");
    expect((await save(initial)).status).toBe(200);
    const reordered=moveNavigation(initial,"albums",-1);
    expect((await save(reordered)).status).toBe(409);
    expect((await save(reordered,initial)).status).toBe(200);
    const read=async()=> (await env.requestJson("/api/config/site")).data.data.site;
    expect((await read()).navigation).toEqual(JSON.parse(JSON.stringify(reordered)));
    env.d1.sqlite.exec("UPDATE pages SET draft=1");
    expect((await save(initial,reordered)).status).toBe(400);
    expect((await save([],reordered)).status).toBe(200);
    expect((await read()).navigation).toEqual([]);
  } finally { env.close(); }
});
