import { expect, test, spyOn } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { createMusicRuntime } from "../../client/src/utils/music/music-runtime";
import { activeLyric, parseLyrics } from "../../client/src/utils/music/lyrics";
import { listeningKey, listKey, PROGRESS_KEY, saveProgress } from "../../client/src/utils/music/listening";
import { parseMetingSong } from "../../client/src/utils/music/meting";
import { musicRouter } from "../../server/src/routes/music";
import { musicTrackError } from "../../shared/music";

class FakeAudio extends EventTarget {
  readyState = 0;
  src = ""; paused = true; currentTime = 0; duration = NaN; volume = 1; muted = false; preload = "";
  getAttribute(name: string) { return name === "src" ? this.src : null; }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  setAttribute() {}
  load() {}
  async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { if (!this.paused) { this.paused = true; this.dispatchEvent(new Event("pause")); } }
}

const tracks = [{ id:"1", title:"One", source:"/sample/one.mp3" }, { id:"2", title:"Two", source:"/sample/protected.mp3?key=old" }];
const options = { provider:"custom" as const, playlist:tracks, defaultMode:"sequence" as const, defaultVolume:0.7 };
function setup() {
  const values = new Map<string,string>();
  const audio = new FakeAudio();
  const getStorage = () => ({ getItem:(k:string)=>values.get(k), setItem:(k:string,v:string)=>values.set(k,v), removeItem:(k:string)=>values.delete(k) } as unknown as Storage);
  return { values, audio, deps:{ getStorage, createAudio:()=>audio as any } };
}

test("only remember a local progress key, wait for a click, and seek after metadata on fresh signed paths",async()=>{
  const { values, audio, deps } = setup();
  const first = createMusicRuntime(options, deps);
  await first.select(1);
  audio.currentTime = 21.49;
  first.pause();
  first.destroy();
  const raw = values.get(PROGRESS_KEY)!;
  expect(JSON.parse(raw).seconds).toBe(21.4);
  expect(raw).not.toMatch(/protected|mp3|Two|key=old/);
  const next = createMusicRuntime({...options,playlist:[{...tracks[1],source:"/sample/protected.mp3?key=renewed"},tracks[0]]},deps);
  await next.initialize();
  expect(next.getSnapshot()).toMatchObject({currentIndex:0,currentTime:21.4,status:"paused",resumePending:true});
  expect(audio.src).toBe("");
  audio.currentTime = 0;
  await next.select(0);
  expect(audio.src).toContain("renewed");
  audio.duration = 51;
  audio.dispatchEvent(new Event("loadedmetadata"));
  expect(audio.currentTime).toBe(21.4);
  expect(next.getSnapshot().resumePending).toBe(false);
  await next.next();
  expect(values.has(PROGRESS_KEY)).toBe(false);
  next.destroy();
});

test("ignore stale playlists, shortened media, inaccessible tracks and disabled storage",async()=>{
  const {values,audio,deps} = setup();
  const set = () => saveProgress(deps.getStorage,{list:listKey(options),track:listeningKey(tracks[0]),seconds:54,online:false});
  set();
  const fresh = createMusicRuntime({...options,playlist:[tracks[1]]},deps);
  expect(fresh.getSnapshot().resumePending).toBe(false);
  expect(values.has(PROGRESS_KEY)).toBe(false);
  fresh.destroy();
  set();
  const next = createMusicRuntime(options,deps);
  await next.play();
  audio.duration=10;
  audio.dispatchEvent(new Event("loadedmetadata"));
  expect(audio.currentTime).toBe(0);
  audio.dispatchEvent(new Event("error"));
  expect(values.has(PROGRESS_KEY)).toBe(false);
  next.destroy();
  const blocked = createMusicRuntime(options,{...deps,getStorage:()=>{throw Error("blocked")}});
  await blocked.play();
  expect(blocked.getSnapshot().status).toBe("playing");
  blocked.destroy();
});

test("restore remote tracks by provider ID and release local controls after a missing feed",async()=>{
  for (const mode of ["good","missing","offline"]) {
    const {values, audio, deps} = setup();
    const config = {...options,provider:"mixed" as const,meting:{server:"netease" as const,id:"123"}};
    const song = {id:"125",url:"https://music.example/audio.mp3",name:"Test"};
    const track = parseMetingSong(song,4,"netease")!;
    saveProgress(deps.getStorage,{list:listKey(config),track:listeningKey(track),seconds:35,online:true});
    const next = createMusicRuntime(config,{...deps,fetch:(async()=>Response.json(mode==="good"?[song]:mode==="missing"?[{...song,id:"126"}]:[])) as any});
    await next.initialize();
    expect(next.getSnapshot().resumePending).toBe(mode==="good");
    expect(values.has(PROGRESS_KEY)).toBe(mode==="good");
    expect(audio.src).toBe("");
    await next.play();
    expect(audio.src).toBe(mode==="good"?song.url:tracks[0].source);
    next.destroy();
  }
});

test("lyrics keep duplicate timestamps and parse ordinary text separately",()=>{
  const timed=parseLyrics("[ti:Title]\n[offset:+150]\n[00:02.5][00:05.010]Test\n[00:00.1]Start\n[00:02.50]More");
  expect(timed.map(t=>t.at)).toEqual([0,2.35,2.35,4.86]);
  expect(activeLyric(timed,3)).toBe(2);
  expect(activeLyric(parseLyrics("Line one\nLine two"),20)).toBe(-1);
  expect(musicTrackError([{...tracks[0], lyrics:"a".repeat(10001)}])).toBeTruthy();
});
test("public config only serves availability, a manager can manage lyrics and readers load a single active track",async()=>{
  const env=new TestEnvironment();
  try {
    const Cookie=(await env.createSuperadmin()).cookie;
    const update=(enable:boolean)=>env.requestJson("/api/config/site",{method:"PUT",headers:{Cookie,"Content-Type":"application/json"},
      body:JSON.stringify({musicEnable:enable,musicProvider:"custom",musicTracks:[{...tracks[0],lyrics:"[00:10.00]This test line"}]})});
    expect((await update(true)).status).toBe(200);
    const config=await env.requestJson("/api/config/site?view=music-editor");
    expect(config.data.data.music.tracks[0].hasLyrics).toBe(true);
    expect(JSON.stringify(config.data)).not.toContain("This test line");
    const edit=await env.requestJson("/api/config/site?view=music-editor",{headers:{Cookie}});
    expect(edit.data.data.music.tracks[0].lyrics).toContain("This test line");
    expect((await env.requestJson("/api/music/lyrics?track=1")).data.lyrics).toContain("This test line");
    expect((await env.requestJson("/api/music/lyrics?track=2")).status).toBe(404);
    await update(false);
    expect((await env.requestJson("/api/music/lyrics?track=1")).status).toBe(404);
  } finally { env.close(); }
});

test("lyrics fetches are bounded and only the issuing resolver receives the original auth",async()=>{
  const seen:string[]=[];
  const spy=spyOn(globalThis,"fetch").mockImplementation((async(url:string,init:any)=>{
    expect(init.redirect).toBe("manual");
    seen.push(String(url));
    return new Response(seen.length===1?"a".repeat(66000):"[00:01]Sample");
  }) as any);
  try {
    expect((await musicRouter.request("/lyrics?server=unknown&id=1")).status).toBe(400);
    const reply=await musicRouter.request("/lyrics?server=netease&id=123&auth=abc&endpoint=1");
    expect((await reply.json() as any).lyrics).toBe("[00:01]Sample");
    expect(seen.length).toBe(2);
    expect(seen[0]).toContain("auth=abc");
    expect(seen[1]).not.toContain("auth=");
  } finally { spy.mockRestore(); }
});
