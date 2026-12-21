import { expect, test, spyOn } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { createMusicController, createMusicRuntime } from "../../client/src/utils/music/music-runtime";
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

test("each return mode works with and without autoplay and a second player cannot undo a pause",async()=>{
  for (const returnMode of ["resume","restart","first"] as const) for (const autoplay of [true,false]) {
    const {audio,deps,values}=setup();
    const play=spyOn(audio,"play");
    const entry={...options,autoplay,returnMode};
    saveProgress(deps.getStorage,{list:listKey(entry),track:listeningKey(tracks[1]),seconds:27,online:false});
    const shared=createMusicController(deps);
    try {
      const a=shared.get(entry);
      const b=shared.get({...entry});
      await Bun.sleep(0);
      const currentIndex=returnMode==="first"?0:1;
      const currentTime=returnMode==="resume"?27:0;
      expect(a.getSnapshot()).toMatchObject({currentIndex,currentTime});
      expect(play).toHaveBeenCalledTimes(autoplay?1:0);
      if (!autoplay) {
        expect(audio.src).toBe("");
        expect(a.getSnapshot().resumePending).toBe(returnMode==="resume");
        await b.toggle();
      }
      audio.duration=180;
      audio.dispatchEvent(new Event("loadedmetadata"));
      expect(audio.currentTime).toBe(currentTime);
      expect(audio.src).toBe(tracks[currentIndex].source);
      expect(b.getSnapshot()).toMatchObject({currentIndex,currentTime,status:"playing",resumePending:false});
      audio.currentTime=49;
      b.pause();
      expect(shared.get(entry).getSnapshot().status).toBe("paused");
      expect(play).toHaveBeenCalledTimes(1);
      expect(values.has(PROGRESS_KEY)).toBe(returnMode!=="first");
    } finally { shared.destroy();play.mockRestore(); }
  }
});

test("an automatic attempt waits for a saved remote track, falls back if missing and a slow feed respects pause",async()=>{
  for (const behavior of ["resume","restart","missing","pause"] as const) {
    const {audio,deps}=setup();
    const entry={...options,autoplay:true,returnMode:behavior==="restart"?"restart" as const:"resume" as const,
      provider:"mixed" as const,meting:{server:"netease" as const,id:"124"}};
    const song={id:"221",url:"https://music.example/remote.mp3",name:"Remote"};
    const target=parseMetingSong(song,2,"netease")!;
    saveProgress(deps.getStorage,{list:listKey(entry),track:listeningKey(target),seconds:39,online:true});
    let finish!:(r:Response)=>void;
    let requested=false;
    const fetcher=()=>requested ? Promise.resolve(Response.json([])) : new Promise<Response>(r=>{requested=true;finish=r;});
    const shared=createMusicController({...deps,fetch:fetcher as typeof fetch});
    try {
      const player=shared.get(entry);
      expect(player.getSnapshot().pendingPlay).toBeTrue();
      await Bun.sleep(0);
      if (behavior==="pause") player.pause();
      finish(Response.json(behavior==="missing"?[]:[song]));
      await player.initialize();
      await Bun.sleep(0);
      if (behavior==="pause") {
        expect(audio.src).toBe("");
        expect(player.getSnapshot().pendingPlay).toBeFalse();
        await player.toggle();
      }
      audio.duration=88;
      audio.dispatchEvent(new Event("loadedmetadata"));
      expect(audio.src).toBe(behavior==="missing"?tracks[0].source:song.url);
      expect(audio.currentTime).toBe(behavior==="missing"||behavior==="restart"?0:39);
      expect(player.getSnapshot().status).toBe("playing");
    } finally { shared.destroy(); }
  }
});

test("returning via browser history uses the configured entry mode once and respects a manual pause",async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,"window");
  const browser=new EventTarget();
  Object.defineProperty(globalThis,"window",{configurable:true,value:browser});
  const show=(persisted:boolean)=>browser.dispatchEvent(Object.assign(new Event("pageshow"),{persisted}));
  try {
    for(const returnMode of ["resume","restart","first"] as const) for(const autoplay of [true,false]){
      const {audio,deps}=setup();
      const play=spyOn(audio,"play");
      const player=createMusicRuntime({...options,returnMode,autoplay},deps);
      try {
        await player.select(1);
        audio.duration=90;
        audio.dispatchEvent(new Event("loadedmetadata"));
        audio.currentTime=39;
        audio.dispatchEvent(new Event("timeupdate"));
        browser.dispatchEvent(new Event("pagehide"));
        // The browser can suspend a media element without a user pause.
        audio.pause();
        show(true);
        await Bun.sleep(0);
        expect(play).toHaveBeenCalledTimes(autoplay?2:1);
        expect(audio.paused).toBe(!autoplay);
        expect(player.getSnapshot().currentIndex).toBe(autoplay && returnMode==="first"?0:1);
        expect(player.getSnapshot().currentTime).toBe(autoplay && returnMode!=="resume"?0:39);
        show(true);
        player.pause();
        browser.dispatchEvent(new Event("pagehide"));
        show(true);
        show(false);
        await Bun.sleep(0);
        expect(play).toHaveBeenCalledTimes(autoplay?2:1);
        expect(audio.paused).toBeTrue();
      } finally {player.destroy();play.mockRestore();}
    }
  } finally {
    if(original) Object.defineProperty(globalThis,"window",original);
    else Reflect.deleteProperty(globalThis,"window");
  }
});

test("a browser refusal preserves the saved offset and can be retried with one press", async()=>{
  const {audio,deps,values}=setup();
  const entry={...options,autoplay:true};
  saveProgress(deps.getStorage,{list:listKey(entry),track:listeningKey(tracks[1]),seconds:13.5,online:false});
  const spy=spyOn(audio,"play").mockRejectedValueOnce(new DOMException("Gesture required","NotAllowedError"));
  const shared=createMusicController(deps);
  try {
    const player=shared.get(entry);
    await Bun.sleep(0);
    expect(player.getSnapshot()).toMatchObject({error:"autoplay-blocked",currentTime:13.5,pendingPlay:false});
    expect(values.has(PROGRESS_KEY)).toBeTrue();
    await shared.get(entry).toggle();
    audio.duration=110;
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(13.5);
    expect(player.getSnapshot()).toMatchObject({error:null,status:"playing",resumePending:false});
    expect(spy).toHaveBeenCalledTimes(2);
  } finally { shared.destroy();spy.mockRestore(); }
});

test("a paused seek on a return visit persists even before audio loads, and seeking to zero clears it",async()=>{
  const {values,deps,audio}=setup();
  const config={...options,autoplay:false,returnMode:"resume" as const};
  saveProgress(deps.getStorage,{list:listKey(config),track:listeningKey(tracks[1]),seconds:36,online:false});
  const visit=createMusicRuntime(config,deps);
  await visit.initialize();
  visit.seek(42.39);
  expect(visit.getSnapshot()).toMatchObject({currentIndex:1,currentTime:42.39,status:"paused"});
  expect(audio.src).toBe("");
  visit.destroy();
  const second=createMusicRuntime(config,deps);
  expect(second.getSnapshot()).toMatchObject({currentIndex:1,currentTime:42.3,resumePending:true});
  second.seek(0);
  expect(second.getSnapshot().resumePending).toBeFalse();
  expect(values.has(PROGRESS_KEY)).toBeFalse();
  second.destroy();
});

test("previously measured duration enables a paused seek without fetching the file and fresh metadata wins",async()=>{
  const {values,deps,audio}=setup();
  const config={...options,autoplay:false,returnMode:"resume" as const};
  const visit=createMusicRuntime(config,deps);
  await visit.select(1);
  audio.duration=132.456;
  audio.currentTime=37;
  visit.pause();
  visit.destroy();
  const stored=values.get(PROGRESS_KEY)!;
  expect(JSON.parse(stored)).toMatchObject({duration:132.5,seconds:37});
  expect(stored).not.toMatch(/protected|mp3|Two|key=old/);
  audio.currentTime=0;
  audio.duration=NaN;
  const next=createMusicRuntime(config,deps);
  expect(next.getSnapshot()).toMatchObject({duration:132.5,currentIndex:1,currentTime:37});
  next.seek(73);
  expect(audio.src).toBe("");
  await next.play();
  audio.duration=119;
  audio.dispatchEvent(new Event("loadedmetadata"));
  expect(next.getSnapshot()).toMatchObject({currentTime:73,duration:119});
  next.destroy();
  for(const duration of [-3,"400",35,1000000,null]){
    values.set(PROGRESS_KEY,JSON.stringify({...JSON.parse(stored),duration}));
    const badHint=createMusicRuntime(config,deps);
    expect(badHint.getSnapshot()).toMatchObject({currentTime:37,duration:0});
    badHint.destroy();
  }
});

test("audio transfer errors preserve the requested offset, retry once on demand and respect a subsequent track switch",async()=>{
  const {values,deps,audio}=setup();
  const config={...options,returnMode:"resume" as const};
  saveProgress(deps.getStorage,{list:listKey(config),track:listeningKey(tracks[1]),seconds:16,online:false});
  const player=createMusicRuntime(config,deps);
  const play=spyOn(audio,"play").mockRejectedValueOnce(new DOMException("Network","NetworkError"));
  try {
    await player.play();
    expect(player.getSnapshot()).toMatchObject({status:"error",error:"source-unavailable",currentIndex:1,currentTime:16,resumePending:true});
    expect(JSON.parse(values.get(PROGRESS_KEY)!).seconds).toBe(16);
    expect(play).toHaveBeenCalledTimes(1);
    await player.toggle();
    audio.duration=180;
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(16);
    audio.currentTime=39.75;
    audio.dispatchEvent(new Event("timeupdate"));
    audio.currentTime=0;
    audio.dispatchEvent(new Event("error"));
    expect(JSON.parse(values.get(PROGRESS_KEY)!).seconds).toBe(39.7);
    expect(play).toHaveBeenCalledTimes(2);
    expect(audio.src).toBe("");
    await player.select(1);
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(39.75);
    expect(play).toHaveBeenCalledTimes(3);
    audio.dispatchEvent(new Event("error"));
    await player.next();
    expect(values.has(PROGRESS_KEY)).toBeFalse();
    expect(player.getSnapshot()).toMatchObject({currentIndex:0,currentTime:0,error:null});
  } finally { player.destroy();play.mockRestore(); }
});

test("an offline playlist keeps the last remote track for retry and a mixed list stays usable",async()=>{
  for(const mixed of [true,false]){
    const {values,deps,audio}=setup();
    const config={...options,provider:mixed ? "mixed" as const : "meting" as const,
      playlist:mixed?tracks:[],meting:{server:"netease" as const,id:"123"}};
    const song={id:"125",url:"https://music.example/audio.mp3",name:"Test"};
    const track=parseMetingSong(song,1,"netease")!;
    saveProgress(deps.getStorage,{list:listKey(config),track:listeningKey(track),seconds:35,online:true});
    let offline=true;
    const fetcher=(async()=>offline ? new Response(null,{status:502}) : Response.json([song])) as typeof fetch;
    const player=createMusicRuntime(config,{...deps,fetch:fetcher});
    try {
      await player.initialize();
      expect(values.has(PROGRESS_KEY)).toBeTrue();
      if(mixed){
        expect(player.getSnapshot().resumePending).toBeFalse();
        await player.play();
        expect(audio.src).toBe(tracks[0].source);
        audio.currentTime=12;
        player.pause();
        expect(JSON.parse(values.get(PROGRESS_KEY)!).online).toBeFalse();
      }else{
        expect(player.getSnapshot()).toMatchObject({status:"error",error:"source-unavailable"});
        offline=false;
        await player.toggle();
        audio.duration=180;
        audio.dispatchEvent(new Event("loadedmetadata"));
        expect(audio.src).toBe(song.url);
        expect(audio.currentTime).toBe(35);
      }
    } finally { player.destroy(); }
  }
});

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
