import { expect, test } from "bun:test";
import { linkedDetail,timelinePath,validTrail } from "../../client/src/utils/moment-navigation";

const path=timelinePath(new URLSearchParams({lang:"zh_CN",category:"摄影 & 旅行",q:"冬日?",tag:"C++",page:"99",next:"https://other.invalid",token:"secret"}));
const trail={id:42,row:18,top:325.5,count:20,loaded:110,path,index:2};

test("returning to the feed preserves only supported filters, never a redirect or login token",()=>{
  const result=new URL(path,"https://example.invalid/");
  expect(result.pathname).toBe("/moments/");
  expect(Object.fromEntries(result.searchParams)).toEqual({lang:"zh_CN",category:"摄影 & 旅行",q:"冬日?",tag:"C++"});
  expect(timelinePath(new URLSearchParams("lang=invalid&next=//example.com"))).toBe("/moments/");
  expect(validTrail(trail)).toBe(true);
  for(const bad of ["//external.example/","/moments/other/","/moments/?token=private","/moments/#discussion-moment:1","/admin/","/moments/1/"]) {
    expect(validTrail({...trail,path:bad})).toBe(false);
  }
});

test("malformed or excessive history positions cannot trigger an unbounded restore",()=>{
  for(const change of [{id:0},{id:1.5},{row:-1},{row:20},{count:0},{loaded:19},{loaded:100001},{top:Infinity},{top:-100000}]) {
    expect(validTrail({...trail,...change})).toBe(false);
  }
  expect(validTrail(null)).toBe(false);
});

test("legacy links retain only a supported language and exact comment anchors, never redirect a loaded card",()=>{
  const params=new URLSearchParams({lang:"zh-TW",q:"qa",next:"https://elsewhere.invalid",token:"secret"});
  const feed=[{id:"217",dbId:217}];
  expect(linkedDetail("#moment-1",params,feed)).toBe("/moments/1/?lang=zh_TW");
  expect(linkedDetail("#discussion-moment:1-comment-2",params,feed)).toBe("/moments/1/?lang=zh_TW#discussion-moment:1-comment-2");
  for (const hash of ["#moment-217","#discussion-moment:217-comment-2","#moment-01","#moment-1?lang=tok","#other"])
    expect(linkedDetail(hash,params,feed)).toBeUndefined();
  params.set("lang","invalid");
  expect(linkedDetail("#moment-12",params,feed)).toBe("/moments/12/");
});
