import { expect, test } from "bun:test";
import { audioRange, servePresetAudio } from "../../client/src/utils/preset-audio";

const file = { url: "/assets/music/url/test.mp3", size: 10, fingerprint: "version1" };
const url = "https://shirine.example" + file.url + "?v=42";
const request = (headers: HeadersInit = {}, method = "GET") => new Request(url, {headers,method});
const noFetch = { async fetch():Promise<Response> { throw new Error("Should not open the asset"); } };
const full = () => new Response("0123456789",{headers:{"Content-Type":"audio/mpeg"}});
const assets = { async fetch() { return full(); } };

test("single preset ranges handle open ends, suffixes, clamping and invalid input", () => {
  expect(audioRange("bytes=0-0",10)).toEqual({start:0,end:0});
  expect(audioRange("bytes=2-",10)).toEqual({start:2,end:9});
  expect(audioRange("bytes=-4",10)).toEqual({start:6,end:9});
  expect(audioRange("bytes=-30",10)).toEqual({start:0,end:9});
  expect(audioRange("bytes=3-43",10)).toEqual({start:3,end:9});
  for (const range of ["bytes=9-0","bytes=10-","bytes=-0"]) expect(audioRange(range,10)).toBe("unsatisfied");
  for (const header of [null,"bytes=-","units=2-4","bytes=0-4,7-8","bytes="+"1".repeat(100)+"-"])
    expect(audioRange(header,10)).toBeNull();
});

test("metadata, validators and unsatisfied requests never open the asset",async()=>{
  const head=await servePresetAudio(request({Range:"bytes=0-1"},"HEAD"),noFetch,file);
  expect(head.status).toBe(200);
  expect(head.body).toBeNull();
  expect(head.headers.get("content-length")).toBe("10");
  expect(head.headers.get("accept-ranges")).toBe("bytes");
  expect(head.headers.get("etag")).toBe('"version1"');
  for (const tag of ['"version1"','*','"other", W/"version1"']) {
    const hit=await servePresetAudio(request({"If-None-Match":tag}),noFetch,file);
    expect(hit.status).toBe(304);
    expect(hit.body).toBeNull();
  }
  const miss=await servePresetAudio(request({Range:"bytes=10-"}),noFetch,file);
  expect(miss.status).toBe(416);
  expect(miss.headers.get("content-range")).toBe("bytes */10");
  expect((await servePresetAudio(request({},"POST"),noFetch,file)).status).toBe(405);
});

test("already partial responses are forwarded once, without visitor credentials",async()=>{
  const upstream={async fetch(r:Request){
    expect(r.url).toBe("https://shirine.example"+file.url);
    expect(r.headers.get("cookie")).toBeNull();
    expect(r.headers.get("authorization")).toBeNull();
    expect(r.headers.get("range")).toBe("bytes=3-6");
    return new Response("3456",{status:206,headers:{"Content-Range":"bytes 3-6/10","Content-Length":"4","Content-Type":"audio/mpeg"}});
  }};
  const res=await servePresetAudio(request({Range:"bytes=3-6","If-Range":'"version1"',Cookie:"test=1",Authorization:"test"}),upstream,file);
  expect(res.status).toBe(206);
  expect(res.headers.get("content-range")).toBe("bytes 3-6/10");
  expect(await res.text()).toBe("3456");
  const expired=await servePresetAudio(request({Range:"bytes=3-6","If-Range":'"old"'}),assets,file);
  expect(expired.status).toBe(200);
  expect(expired.headers.has("content-range")).toBeFalse();
  expect(await expired.text()).toBe("0123456789");
});

test("a whole-file upstream streams the requested bytes across chunks and stops early",async()=>{
  let canceled=false;
  const parts=["01","234","56","78","9"];
  const upstream={async fetch(){
    return new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        const part=parts.shift();
        if (part) controller.enqueue(new TextEncoder().encode(part));
        else controller.close();
      },
      cancel(){canceled=true;},
    }));
  }};
  const res=await servePresetAudio(request({Range:"bytes=3-5"}),upstream,file);
  expect(res.status).toBe(206);
  expect(res.headers.get("content-length")).toBe("3");
  expect(await res.text()).toBe("345");
  expect(canceled).toBeTrue();
  const wav=await servePresetAudio(request({Range:"bytes=-1"}),assets,{...file,url:"/assets/audio/Baka.wav"});
  expect(wav.headers.get("content-type")).toBe("audio/wav");
  expect(await wav.text()).toBe("9");
});

test("missing, truncated and mismatched files cannot masquerade as valid audio",async()=>{
  for (const [response,status] of [
    [new Response(null,{status:404}),404],
    [new Response("0123456789",{headers:{"Content-Type":"text/html"}}),502],
    [new Response("abc",{headers:{"Content-Length":"3"}}),502],
    [new Response("123",{status:206,headers:{"Content-Range":"bytes 1-3/10"}}),502],
  ] as const) {
    const res=await servePresetAudio(request({Range:"bytes=0-2"}),{fetch:async()=>response},file);
    expect(res.status).toBe(status);
    expect(res.headers.get("cache-control")).toBe("no-store");
  }
  const short=await servePresetAudio(request({Range:"bytes=7-8"}),{fetch:async()=>new Response(Uint8Array.of(0,1,2))},file);
  await expect(short.text()).rejects.toThrow("Incomplete preset audio");
});
