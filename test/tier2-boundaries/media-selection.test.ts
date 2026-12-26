import { test, expect } from "bun:test";
import { addTargets, allTargets, batchOutcome } from "../../client/src/utils/media-replacement";
import type { ReplacementPage } from "../../shared/media-references";

const post = {kind:"post",id:"7",title:"A",draft:false,revision:"one"} as const;
const album = {kind:"album",id:"7",title:"B",draft:false,revision:"two",restricted:true} as const;
const history = {kind:"revision",id:"8",title:"C",draft:true} as const;
const pages:ReplacementPage[] = [
  {targets:[post,history],snapshot:"abc",total:3,more:true},
  {targets:[album],snapshot:"abc",total:3,more:false},
];
test("cross-page selections skip locked copies, deduplicate exact keys and retain separate types",async()=>{
  const progress:number[]=[];
  const selected=await allTargets(pages[0],[album],async page=>pages[page-1],n=>progress.push(n));
  expect(progress).toEqual([2,3]);
  expect(selected).toEqual([album,post]);
  expect(addTargets([post],[history,post])).toEqual([post]);
  expect(addTargets([post],[{...post,revision:"other"}])).toBeNull();
});
test("reject an incomplete, reordered, duplicate or concurrently edited scan",async()=>{
  for(const second of [null,{...pages[1],snapshot:"new"},{...pages[1],targets:[post]},
    {...pages[1],targets:[]},{...pages[1],targets:[{...album,revision:"new"}]}]){
    const result=await allTargets(pages[0],[album],async page=>page===1?pages[0]:second,()=>{});
    expect(result).toBeNull();
  }
});
test("batch retry preserves only unconfirmed work and distinguishes stale items",()=>{
  expect(batchOutcome([post,album],[{...post,status:"updated"},{...album,status:"changed"}]))
    .toEqual({updated:[post],changed:[album],failed:[]});
  expect(batchOutcome([post,album],[{...post,status:"updated"},{...post,status:"failed"}]).failed).toEqual([post,album]);
  expect(batchOutcome([post],undefined).failed).toEqual([post]);
});
