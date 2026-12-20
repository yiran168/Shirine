import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { audioSizeLimit } from "../../shared/audio-format";
import { streamAudio } from "../../server/src/core/audio-stream";
import { editorMediaPath } from "../../client/src/utils/media-library";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

function splitAudio(bytes: Uint8Array, failed = false) {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i === bytes.length) {
        if (failed) throw new Error("interrupted");
        controller.close();
      } else controller.enqueue(bytes.subarray(i, ++i));
    },
  });
}

const sample = new TextEncoder().encode("ID3\x04 test split into many chunks");
const mime = "audio/mpeg";
const name = "夏日 云边.mp3";
const raw = (cookie:string, bytes = sample, size = bytes.length, type = mime) => ({
  method: "POST",
  headers: {
    Cookie: cookie,
    "Content-Type": type,
    "X-Shirine-Size": String(size),
    "X-Shirine-Filename": encodeURIComponent(name),
    "X-Shirine-Storage": "r2",
  },
  body: bytes,
});

test("streamed uploads require editor privileges and reject incorrect types and size before storage",async()=>{
  const owner = await env.createSuperadmin();
  const viewer = await env.createUser("audio_viewer");
  expect((await env.request("/api/upload", raw(""))).status).toBe(401);
  expect((await env.request("/api/upload", raw(viewer.cookie))).status).toBe(403);
  for (const n of [0, -1, NaN, Infinity, audioSizeLimit+1]) {
    expect((await env.request("/api/upload",raw(owner.cookie,sample,n))).status).toBe(413);
  }
  for (const type of ["audio/mp4","audio/html","audio/ogg"]) {
    expect((await env.request("/api/upload",raw(owner.cookie,sample,sample.length,type))).status).toBe(400);
  }
  expect((await env.request("/api/upload",raw(owner.cookie,new Uint8Array(18)))).status).toBe(400);
  const conflict = raw(owner.cookie);
  Object.assign(conflict.headers,{"content-length":String(sample.length+1)});
  expect((await env.request("/api/upload",conflict)).status).toBe(413);
  expect((await env.storage.list()).objects).toHaveLength(0);
});

test("R2 streaming uses selected storage, protected links, correct names and exact bytes",async()=>{
  const admin=await env.createSuperadmin();
  const {data,status}=await env.requestJson("/api/upload",raw(admin.cookie));
  expect(status).toBe(200);
  expect(data.originalName).toBe(name);
  expect(data.size).toBe(sample.length);
  expect(data.key).toMatch(/^audio\/[a-f0-9-]+\.mp3$/);
  expect(editorMediaPath(data.url)).toBe("/api/blob/"+data.key);
  expect((await env.request(editorMediaPath(data.url))).status).not.toBe(200);
  const object=await env.storage.get(data.key);
  expect(new Uint8Array(await object!.arrayBuffer())).toEqual(sample);
  const list=await env.requestJson("/api/upload?storage=r2",{headers:{Cookie:admin.cookie}});
  expect(list.data.objects[0].originalName).toBe(name);
});

test("split audio headers, early EOF, byte overruns and interrupted transfers never produce partial objects",async()=>{
  const put=(size:number,fail=false)=>streamAudio(env.env as any,splitAudio(sample,fail),size,mime,"a/../"+name,"r2");
  await expect(put(sample.length-1)).rejects.toThrow();
  await expect(put(sample.length+1)).rejects.toThrow();
  await expect(put(sample.length,true)).rejects.toThrow();
  expect((await env.storage.list()).objects).toHaveLength(0);
  const result=await put(sample.length);
  expect(result.originalName).toBe(name);
  expect(new Uint8Array(await (await env.storage.get(result.key))!.arrayBuffer())).toEqual(sample);
});
