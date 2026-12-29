import { afterEach, describe, expect, it, jest, spyOn } from "bun:test";
import { musicRouter } from "../../server/src/routes/music";
import { resolveMusicOptions } from "../../client/src/config/musicConfig";
import { fetchMetingTracks } from "../../client/src/utils/music/meting";
import { createTestEnv } from "../helpers/test-env";
import { createMusicRuntime, createMusicController } from "../../client/src/utils/music/music-runtime";

let fetchSpy: ReturnType<typeof spyOn> | undefined;
afterEach(() => { fetchSpy?.mockRestore(); fetchSpy = undefined; });

describe("Music provider responses", () => {
  it("keeps query credentials and signed object paths out of request logs", async () => {
    const env = createTestEnv();
    const logs = spyOn(console, "log").mockImplementation(() => {});
    try {
      await env.request("/api/music/url?server=unknown&id=42&auth=MUSIC_AUTH_EXAMPLE");
      await env.request("/api/blob/PRIVATE_IMAGE.webp?signature=PRIVATE_SIGNATURE");
      await env.request("/api/health?token=PRIVATE_TOKEN");
      const entries = JSON.stringify(logs.mock.calls);
      expect(entries).toContain("/api/health");
      expect(entries).not.toContain("MUSIC_AUTH_EXAMPLE");
      expect(entries).not.toContain("PRIVATE_IMAGE");
      expect(entries).not.toContain("PRIVATE_SIGNATURE");
      expect(entries).not.toContain("PRIVATE_TOKEN");
    } finally { logs.mockRestore(); }
  });
  it("continues rendering after an old library with missing IDs or broken entries", () => {
    const config = {
      provider: "mixed", enable: true, defaultMode: "sequence", defaultVolume: .7, meting: { id: 42 },
      tracks: [
        { title: "Old", source: "/assets/old.mp3" }, null, { source: true, title: "Broken" },
        { title: 12, source: "/assets/weird.mp3" }, { id: 17, title: "Number", source: "/assets/number.mp3" },
        { id: "17", title: "Duplicate", source: "/assets/repeat.mp3" }, { title: "No audio" },
        { title: "Bad scheme", source: "data:audio/mpeg,..." },
      ],
    } as any;
    const resolved = resolveMusicOptions(config);
    expect(resolved?.playlist.map(t => t.id)).toEqual(["legacy-track-1", "17"]);
    expect(resolved?.meting?.id).toBe("42");
    expect(resolveMusicOptions({ ...config, tracks: {}, meting: null })).toBeNull();
    expect(resolveMusicOptions({ ...config, tracks: [], meting: { id: {} } })).toBeNull();
  });
  it("normalizes legacy IDs and rejects broken updates before writing unrelated site settings", async () => {
    const env = createTestEnv();
    const admin = await env.createSuperadmin();
    const save = (config: unknown) => env.requestJson("/api/config/site", {
      method: "PUT", headers: { Cookie: admin.cookie, "Content-Type": "application/json" }, body: JSON.stringify(config),
    });
    const tracks = [{ title: "Old", source: "/assets/old.mp3" }];
    expect((await save({title:"Shirine", musicTracks: tracks})).status).toBe(200);
    const read = async () => (await env.requestJson("/api/config/site")).data.data;
    expect((await read()).music.tracks[0].id).toBe("legacy-track-1");
    expect((await read()).music.returnMode).toBe("resume");
    for(const musicReturnMode of ["restart","first","resume"]){
      expect((await save({musicReturnMode,musicAutoplay:false})).status).toBe(200);
      expect((await read()).music).toMatchObject({returnMode:musicReturnMode,autoplay:false});
      expect((await read()).music.tracks[0].id).toBe("legacy-track-1");
    }
    expect((await save({musicAutoplay:true})).status).toBe(200);
    for (const body of [
      { musicTracks: [null] }, { musicTracks: [{title:"Missing"}] },
      { music: { tracks: [{title:"Bad", source:"javascript:void(0)"}] } },
      { music: { autoplay: "false" } },{musicReturnMode:true},{music:{returnMode:"off"}},
      {domain:"music",config:{returnMode:null}},
      { domain: "music", config: { tracks: [ { ...tracks[0], id: "x" }, { ...tracks[0], id: "x" } ] } },
    ]) {
      expect((await save({title: "Unexpected change", ...body})).status).toBe(400);
    }
    const after = await read();
    expect(after.title).toBe("Shirine");
    expect(after.music.tracks[0].title).toBe("Old");
    expect((await save({ musicTracks: [] })).status).toBe(200);
    expect((await read()).music.tracks).toEqual([]);
  });
  it("keeps valid online songs if one item is malformed or uses artist arrays", async () => {
    const list = await fetchMetingTracks({ id:"42" }, (async () => Response.json([
      { name: 4, url: "https://audio.example.test/bad.mp3" },
      { name: "Missing", url: {} }, { name:"Invalid", url:"javascript:alert(1)" },
      { name: "OK", artist:["A", "B"], pic: {}, url: "/api/music/url?server=netease&id=42" },
    ])) as typeof fetch);
    expect(list).toHaveLength(1);
    expect(list[0].artist).toBe("A / B");
    expect(list[0].cover).toBeUndefined();
  });
  for (const provider of ["netease", "tencent", "kugou"]) {
    it(`preserves ${provider} track authorization and resolves an actual audio URL`, async () => {
      fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
        const url = new URL(String(input));
        expect(url.searchParams.get("server")).toBe(provider);
        if (url.searchParams.get("type") === "playlist") return Response.json([{name:"Playable song", id:"42", url:`https://api.i-meto.com/meting/api?server=${provider}&type=url&id=42&auth=abc123`}]);
        expect(url.searchParams.get("auth")).toBe("abc123");
        return new Response(null, {status:302, headers:{Location:"https://audio.example.test/42.mp3"}});
      });
      const list = await (await musicRouter.request(`/playlist?server=${provider}&id=1`)).json() as any[];
      expect(list[0].url).toContain("auth=abc123");
      const response = await musicRouter.request(list[0].url.replace("/api/music", ""));
      expect(await response.json()).toEqual({success:true,url:"https://audio.example.test/42.mp3"});
    });
  }
  it("returns an explicit unavailable result for empty upstream audio, and rejects arbitrary providers", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({url:""}));
    expect((await musicRouter.request("/url?server=netease&id=42")).status).toBe(422);
    expect((await musicRouter.request("/url?server=http://127.0.0.1&id=42")).status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
  it("falls back when a provider returns a playlist but its audio resolver is broken", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = new URL(String(input));
      if (url.hostname === "api.i-meto.com") return new Response(null,{status:404});
      expect(url.searchParams.has("auth")).toBe(false);
      return new Response(null,{status:302,headers:{Location:"https://audio.example.test/working.mp3"}});
    });
    const response = await musicRouter.request("/url?server=netease&id=42&auth=abc123");
    expect(response.status).toBe(200);
    expect((await response.json() as any).url).toBe("https://audio.example.test/working.mp3");
  });
});

class FakeAudio extends EventTarget {
  readyState = 0;
  seeking = false;
  src = ""; paused = true; currentTime = 0; duration = NaN; volume = 1; muted = false; preload = "";
  getAttribute(name: string) { return name === "src" ? this.src : null; }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  setAttribute() {}
  load() {}
  async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { if (!this.paused) { this.paused = true; this.dispatchEvent(new Event("pause")); } }
}
const tracks = [{id:"one",title:"One",source:"/api/music/url?server=netease&id=1"},{id:"two",title:"Two",source:"/assets/music/two.mp3"}];
function runtime(audio: FakeAudio, fetcher: typeof fetch) {
  return createMusicRuntime({provider:"custom",playlist:tracks,defaultVolume:0.7,defaultMode:"sequence"}, {createAudio:()=>audio as any,getStorage:()=>null,fetch:fetcher});
}
const presetOptions = {
  provider:"custom" as const,
  playlist:tracks.map(t => ({...t, source:"/assets/music/url/"+t.id+".mp3"})),
  defaultVolume:0.7, defaultMode:"sequence" as const
};
function presetRuntime(audio: FakeAudio) {
  return createMusicRuntime(presetOptions,{createAudio:()=>audio as any,getStorage:()=>null});
}
describe("Music buffering", () => {
  it("waits for the saved range even if time zero emitted canplay, playing and a resolved play promise", async () => {
    jest.useFakeTimers();
    const audio = new FakeAudio();
    const player = presetRuntime(audio);
    try {
      player.seek(128.8);
      audio.play = async () => {
        audio.paused = false;
        audio.dispatchEvent(new Event("play"));
        audio.duration = 241;
        audio.readyState = 1;
        audio.seeking = true;
        audio.dispatchEvent(new Event("loadedmetadata"));
        audio.dispatchEvent(new Event("canplay"));
        audio.dispatchEvent(new Event("playing"));
        audio.dispatchEvent(new Event("seeking"));
        audio.dispatchEvent(new Event("waiting"));
      };
      await player.play();
      jest.advanceTimersByTime(19_000);
      expect(audio.currentTime).toBe(128.8);
      expect(player.getSnapshot()).toMatchObject({status:"loading",pendingPlay:true,currentTime:128.8,error:null});
      audio.seeking = false;
      audio.readyState = 4;
      audio.dispatchEvent(new Event("seeked"));
      audio.dispatchEvent(new Event("playing"));
      jest.advanceTimersByTime(60_000);
      expect(player.getSnapshot()).toMatchObject({status:"playing",pendingPlay:false,currentTime:128.8,error:null});
    } finally { player.destroy(); jest.useRealTimers(); }
  });

  it("waits separately for the first bytes and the resume request while both players stay in sync", async () => {
    jest.useFakeTimers();
    const audio = new FakeAudio();
    let finish!: () => void;
    const pending = new Promise<void>(r => { finish = r; });
    audio.play = async () => {
      audio.paused = false;
      audio.dispatchEvent(new Event("play"));
      await pending;
    };
    const shared = createMusicController({createAudio:()=>audio as any,getStorage:()=>null});
    try {
      const a = shared.get(presetOptions);
      const b = shared.get(presetOptions);
      a.seek(25.7);
      const start = b.play();
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(19_000);
      expect(a.getSnapshot()).toMatchObject({status:"loading",pendingPlay:true});
      audio.readyState = 1;
      audio.seeking = true;
      audio.duration = 241;
      audio.dispatchEvent(new Event("loadedmetadata"));
      audio.dispatchEvent(new Event("seeking"));
      jest.advanceTimersByTime(19_000);
      expect(b.getSnapshot()).toMatchObject({currentTime:25.7,status:"loading",pendingPlay:true});
      audio.seeking = false;
      audio.readyState = 4;
      audio.dispatchEvent(new Event("playing"));
      finish();
      await start;
      expect(a.getSnapshot()).toMatchObject({status:"playing",pendingPlay:false,currentTime:25.7});
      expect(b.getSnapshot()).toEqual(a.getSnapshot());
      jest.advanceTimersByTime(91_000);
      expect(b.getSnapshot().error).toBeNull();
    } finally { finish(); shared.destroy(); jest.useRealTimers(); }
  });

  it("allows progress but stops an endlessly buffering track without skipping or losing its position", async () => {
    jest.useFakeTimers();
    const audio = new FakeAudio();
    const player = presetRuntime(audio);
    try {
      await player.play();
      audio.duration = 241;
      audio.currentTime = 42.5;
      audio.readyState = 1;
      audio.dispatchEvent(new Event("timeupdate"));
      audio.dispatchEvent(new Event("waiting"));
      for (let i = 0; i < 4; i++) {
        jest.advanceTimersByTime(10_000);
        audio.dispatchEvent(new Event("progress"));
        audio.dispatchEvent(new Event("waiting"));
        expect(player.getSnapshot().pendingPlay).toBeTrue();
      }
      jest.advanceTimersByTime(5_001);
      expect(player.getSnapshot()).toMatchObject({error:"source-unavailable",currentTime:42.5,currentIndex:0,resumePending:true});
      expect(audio.src).toBe("");
      expect(audio.paused).toBeTrue();
      audio.currentTime = 0;
      await player.toggle();
      audio.dispatchEvent(new Event("loadedmetadata"));
      expect(audio.currentTime).toBe(42.5);
    } finally { player.destroy(); jest.useRealTimers(); }
  });

  it("cancels both timers when the listener pauses, changes songs or leaves during buffering", async () => {
    for (const operation of ["pause","next","destroy"]) {
      jest.useFakeTimers();
      const audio = new FakeAudio();
      const player = presetRuntime(audio);
      try {
        await player.play();
        audio.currentTime = 17;
        audio.dispatchEvent(new Event("waiting"));
        expect(player.getSnapshot().pendingPlay).toBeTrue();
        if (operation === "next") await player.next();
        else if (operation === "destroy") player.destroy();
        else await player.toggle();
        const state = player.getSnapshot();
        audio.dispatchEvent(new Event("progress"));
        jest.advanceTimersByTime(70_000);
        expect(player.getSnapshot()).toEqual(state);
        expect(state.error).toBeNull();
        expect(audio.paused).toBe(operation !== "next");
        if (operation === "next") expect(state.currentIndex).toBe(1);
      } finally { player.destroy(); jest.useRealTimers(); }
    }
  });

  it("does not extend a silent external source or accept its late playback after timeout", async () => {
    jest.useFakeTimers();
    const audio = new FakeAudio();
    const player = createMusicRuntime({...presetOptions,playlist:[{...tracks[0],source:"https://audio.example.test/one.mp3"}]},
      {createAudio:()=>audio as any,getStorage:()=>null});
    try {
      let finish!: () => void;
      const pending = new Promise<void>(r => { finish = r; });
      audio.play = async () => {
        audio.paused = false;
        audio.dispatchEvent(new Event("play"));
        await pending;
      };
      const play = player.play();
      await Promise.resolve();
      await Promise.resolve();
      expect(audio.paused).toBeFalse();
      jest.advanceTimersByTime(15_001);
      finish();
      await play;
      audio.dispatchEvent(new Event("playing"));
      expect(audio.paused).toBeTrue();
      expect(player.getSnapshot()).toMatchObject({error:"source-unavailable",pendingPlay:false});
    } finally { player.destroy(); jest.useRealTimers(); }
  });
});

describe("Music playback recovery", () => {
  it("plays local tracks immediately while one slow remote list hydrates both controls", async () => {
    const audio = new FakeAudio();
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    let requests = 0;
    const shared = createMusicController({
      createAudio: () => audio as any, getStorage: () => null,
      fetch: (async () => { requests++; return pending; }) as typeof fetch,
    });
    const options = {
      provider: "mixed" as const, defaultVolume: 0.4, defaultMode: "sequence" as const,
      playlist: [tracks[1], { id: "three", title: "Three", source: "/assets/music/three.mp3" }],
      meting: { server: "netease" as const, id: "42" },
    };
    const sidebar = shared.get(options);
    const floating = shared.get(options);
    try {
      expect(requests).toBe(0);
      const loading = sidebar.initialize();
      const start = floating.play();
      await Bun.sleep(0);
      expect(audio.src).toBe(tracks[1].source);
      expect(sidebar.getSnapshot().status).toBe("playing");
      expect(requests).toBe(1);
      await sidebar.next();
      audio.currentTime = 7;
      audio.duration = 182;
      audio.dispatchEvent(new Event("loadedmetadata"));
      audio.dispatchEvent(new Event("timeupdate"));
      floating.pause();
      finish(Response.json([{ id: "4", name: "Remote", url: "https://audio.example.test/four.mp3" }]));
      await Promise.all([loading, start]);
      expect(requests).toBe(1);
      expect(sidebar.getSnapshot().status).toBe("paused");
      expect(sidebar.getSnapshot().currentTime).toBe(7);
      expect(sidebar.getSnapshot().duration).toBe(182);
      expect(sidebar.getSnapshot().playlist).toHaveLength(3);
      expect(floating.getSnapshot().currentTrack?.id).toBe("three");
      await sidebar.next();
      expect(floating.getSnapshot().currentTrack?.title).toBe("Remote");
      expect(audio.src).toBe("https://audio.example.test/four.mp3");
    } finally { shared.destroy(); }
  });

  it("expands a mixed list once after playback advances, without counting seeks, pauses or discarded pages", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    const browser = new EventTarget();
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    const audio = new FakeAudio();
    let requests = 0;
    const shared = createMusicController({
      createAudio: () => audio as any, getStorage: () => null,
      fetch: (async () => {
        requests++;
        return Response.json([{ id: "3", name: "Remote", url: "https://audio.example.test/three.mp3" }]);
      }) as typeof fetch,
    });
    const options = { ...presetOptions, provider: "mixed" as const, meting: { id: "1" } };
    const player = shared.get(options);
    const widget = shared.get(options);
    const update = (time: number) => {
      audio.currentTime = time;
      audio.dispatchEvent(new Event("timeupdate"));
    };
    try {
      await player.play();
      audio.duration = 90;
      audio.readyState = 4;
      audio.dispatchEvent(new Event("loadedmetadata"));
      update(.2);
      widget.seek(25);
      update(25.2);
      widget.pause();
      update(26);
      await Bun.sleep(0);
      expect(requests).toBe(0);
      await widget.play();
      // The next document can take seconds to arrive. WebKit forbids fetch
      // in the old document during that interval, before pagehide fires.
      const leaving = new Event("beforeunload", { cancelable: true });
      browser.dispatchEvent(leaving);
      expect(leaving.defaultPrevented).toBeFalse();
      update(26.75);
      await Bun.sleep(0);
      expect(requests).toBe(0);
      browser.dispatchEvent(new Event("pagehide"));
      update(27);
      await Bun.sleep(0);
      expect(requests).toBe(0);
      browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
      update(27.5);
      update(28);
      await Bun.sleep(0);
      expect(requests).toBe(1);
      expect(widget.getSnapshot().playlist).toHaveLength(3);
      expect(player.getSnapshot()).toMatchObject({ currentIndex: 0, currentTime: 28, status: "playing" });
      await player.next();
      update(0);
      update(1);
      await Bun.sleep(0);
      expect(requests).toBe(1);
      expect(widget.getSnapshot().currentTrack?.id).toBe("two");
    } finally {
      shared.destroy();
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("still loads the mixed list after a cancelled navigation and removes the temporary listener", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    const browser = new EventTarget();
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    const audio = new FakeAudio();
    const remove = spyOn(browser, "removeEventListener");
    let requests = 0;
    const player = createMusicRuntime({ ...presetOptions, provider: "mixed", meting: { id: "1" } }, {
      createAudio: () => audio as any, getStorage: () => null,
      fetch: (async () => { requests++; return Response.json([]); }) as typeof fetch,
    });
    try {
      await player.play();
      browser.addEventListener("beforeunload", event => event.preventDefault(), { once: true });
      browser.dispatchEvent(new Event("beforeunload", { cancelable: true }));
      remove.mockClear();
      audio.currentTime = 1;
      audio.dispatchEvent(new Event("timeupdate"));
      await Bun.sleep(0);
      expect(requests).toBe(1);
      expect(remove.mock.calls.some(([type]) => type === "beforeunload")).toBeTrue();
      expect(player.getSnapshot().status).toBe("playing");
    } finally {
      player.destroy();
      remove.mockRestore();
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  it("keeps a failed background expansion from retrying on every time update", async () => {
    const audio = new FakeAudio();
    let requests = 0;
    const player = createMusicRuntime({ ...presetOptions, provider: "mixed", meting: { id: "1" } }, {
      createAudio: () => audio as any, getStorage: () => null,
      fetch: (async () => {
        requests++;
        return Response.json([]);
      }) as typeof fetch,
    });
    try {
      await player.play();
      let firstAttempt = 0;
      for (const n of [1, 2, 3, 4, 5]) {
        audio.currentTime = n;
        audio.dispatchEvent(new Event("timeupdate"));
        await Bun.sleep(0);
        if (n === 1) {
          expect(requests).toBeGreaterThan(0);
          firstAttempt = requests;
        } else {
          expect(requests).toBe(firstAttempt);
        }
      }
      await player.initialize();
      expect(requests).toBe(2 * firstAttempt);
      expect(player.getSnapshot().status).toBe("playing");
      expect(player.getSnapshot().currentTime).toBe(5);
    } finally { player.destroy(); }
  });

  it("does not download audio or fetch the mixed list when the browser blocks autoplay", async () => {
    const audio = new FakeAudio();
    const load = spyOn(audio, "load");
    const play = audio.play.bind(audio);
    audio.play = async () => { throw new DOMException("Gesture required", "NotAllowedError"); };
    let requests = 0;
    const player = createMusicRuntime({
      provider: "mixed", playlist: [tracks[1]], meting: { id: "1" }, defaultMode: "sequence", defaultVolume: .7,
    }, {
      createAudio: () => audio as any, getStorage: () => ({ getItem: () => "0.25" }) as any,
      fetch: (async () => { requests++; return Response.json([{ name: "Other", url: "/assets/music/x.mp3" }]); }) as typeof fetch,
    });
    try {
      expect(player.getSnapshot().volume).toBe(.25);
      await player.play();
      expect(audio.volume).toBe(.25);
      expect(audio.preload).toBe("none");
      expect(load).not.toHaveBeenCalled();
      expect(requests).toBe(0);
      audio.dispatchEvent(new Event("loadedmetadata"));
      expect(player.getSnapshot().error).toBe("autoplay-blocked");
      await player.initialize();
      expect(player.getSnapshot().error).toBe("autoplay-blocked");
      expect(player.getSnapshot().playlist).toHaveLength(2);
      audio.play = play;
      await player.toggle();
      expect(player.getSnapshot().status).toBe("playing");
      expect(requests).toBe(1);
    } finally { player.destroy(); load.mockRestore(); }
  });

  it("does not restart a manually paused track when a delayed audio URL resolves", async () => {
    const audio = new FakeAudio();
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    const player = runtime(audio, (async () => (await pending).clone()) as typeof fetch);
    try {
      const start = player.play();
      await Bun.sleep(0);
      expect(player.getSnapshot().pendingPlay).toBe(true);
      await player.toggle();
      expect(player.getSnapshot().pendingPlay).toBe(false);
      finish(Response.json({ success: true, url: "https://audio.example.test/one.mp3" }));
      await start;
      expect(audio.src).toBe("");
      expect(audio.paused).toBe(true);
      expect(player.getSnapshot().status).toBe("ready");
      await player.play();
      expect(player.getSnapshot().status).toBe("playing");
    } finally { player.destroy(); }
  });

  it("cancels waiting for an online-only playlist without starting an audio transfer", async () => {
    const audio = new FakeAudio();
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    const player = createMusicRuntime({
      provider: "meting", playlist: [], meting: { id: "424" }, defaultMode: "sequence", defaultVolume: .7,
    }, { createAudio: () => audio as any, getStorage: () => null, fetch: (() => pending) as typeof fetch });
    try {
      const play = player.play();
      await Bun.sleep(0);
      expect(player.getSnapshot().pendingPlay).toBe(true);
      await player.next();
      await player.previous();
      expect(player.getSnapshot().error).toBeNull();
      await player.toggle();
      expect(player.getSnapshot().pendingPlay).toBe(false);
      finish(Response.json([{ id: "42", name: "Song", url: "https://audio.example.test/42.mp3" }]));
      await play;
      expect(audio.paused).toBe(true);
      expect(audio.src).toBe("");
      expect(player.getSnapshot().status).toBe("ready");
      expect(player.getSnapshot().currentTrack?.title).toBe("Song");
      await player.play();
      expect(player.getSnapshot().status).toBe("playing");
    } finally { player.destroy(); }
  });

  it("applies the last seek during loading once, without duplicate requests or losing playback", async () => {
    const audio = new FakeAudio();
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    let requests = 0;
    const player = runtime(audio, (async () => { requests++; return pending; }) as typeof fetch);
    try {
      player.seek(8);
      expect(requests).toBe(0);
      expect(player.getSnapshot().currentTime).toBe(8);
      const play = player.play();
      player.seek(29);
      player.seek(34);
      expect(requests).toBe(1);
      finish(Response.json({ success: true, url: "https://audio.example.test/one.mp3" }));
      await play;
      expect(player.getSnapshot().currentTime).toBe(34);
      audio.readyState = 1;
      audio.duration = 30;
      audio.dispatchEvent(new Event("loadedmetadata"));
      expect(audio.currentTime).toBe(30);
      expect(player.getSnapshot().currentTime).toBe(30);
      expect(player.getSnapshot().status).toBe("playing");
      player.seek(12);
      audio.dispatchEvent(new Event("pause"));
      expect(player.getSnapshot().status).toBe("playing");
      expect(audio.currentTime).toBe(12);
      player.pause();
      player.seek(21);
      expect(player.getSnapshot().status).toBe("paused");
      expect(audio.currentTime).toBe(21);
      expect(requests).toBe(1);
    } finally { player.destroy(); }
  });

  it("renews expired R2 audio before playing and does not retry an authorization failure", async () => {
    const audio = new FakeAudio();
    const expired = `/api/blob/music/one.mp3?expires=1&signature=${"a".repeat(64)}`;
    const renewed = expired.replace("expires=1&", `expires=${Math.floor(Date.now()/1000)+600}&`);
    let allowed = true, renewals = 0;
    const player = createMusicRuntime({provider:"custom",playlist:[{id:"one",title:"One",source:expired}],defaultVolume:.7,defaultMode:"sequence"}, {
      createAudio:()=>audio as any, getStorage:()=>null,
      fetch: (async (url: any, options: any) => {
        renewals++;
        expect(String(url)).toContain("/api/media/refresh?url=");
        expect(options.method).toBe("POST");
        expect(options.credentials).toBe("same-origin");
        return Response.json(allowed ? {success:true,url:renewed} : {success:false}, {status:allowed?200:403});
      }) as typeof fetch,
    });
    try {
      await player.play();
      expect(renewals).toBe(1);
      expect(audio.src).toBe(renewed);
      expect(player.getSnapshot().status).toBe("playing");
      audio.dispatchEvent(new Event("error"));
      allowed = false;
      await player.play();
      expect(renewals).toBe(2);
      expect(audio.src).toBe("");
      expect(player.getSnapshot().error).toBe("source-unavailable");
    } finally { player.destroy(); }
  });
  it("lets a music control handle the first gesture exactly once after a blocked autoplay", async () => {
    const old = ["document", "Element", "KeyboardEvent"].map(key =>
      [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    class Target {
      constructor(private controls: boolean) {}
      closest(selector: string) {
        return this.controls && selector.split(", ").includes("[data-music-controls]") ? this : null;
      }
    }
    const doc = new EventTarget();
    const add = spyOn(doc, "addEventListener");
    const audio = new FakeAudio();
    let player: ReturnType<typeof presetRuntime> | undefined;
    try {
      for (const [key, value] of Object.entries({ document: doc, Element: Target, KeyboardEvent: class {} })) {
        Object.defineProperty(globalThis, key, { configurable: true, value });
      }
      for (const controls of [true, false]) {
        add.mockClear();
        audio.play = async () => { throw new DOMException("Gesture required", "NotAllowedError"); };
        player = presetRuntime(audio);
        await player.play();
        const click = add.mock.calls.find(([name]) => name === "click")?.[1] as EventListener;
        expect(typeof click).toBe("function");
        audio.play = FakeAudio.prototype.play.bind(audio);
        click({ isTrusted: true, target: new Target(controls) } as unknown as Event);
        if (controls) {
          expect(player.getSnapshot().error).toBe("autoplay-blocked");
          await player.toggle();
        }
        await Bun.sleep(0);
        expect(player.getSnapshot().status).toBe("playing");
        expect(audio.paused).toBe(false);
        player.destroy();
        player = undefined;
      }
    } finally {
      player?.destroy();
      add.mockRestore();
      for (const [key, descriptor] of old) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it("waits for a committed click or keyboard gesture to resume playback and cleans up both handlers", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "document");
    const doc = new EventTarget();
    const add = spyOn(doc, "addEventListener");
    const remove = spyOn(doc, "removeEventListener");
    Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
    const audio = new FakeAudio();
    audio.play = async () => { throw new DOMException("Gesture required", "NotAllowedError"); };
    const player = runtime(audio, (async()=>Response.json({success:true,url:"https://audio.example.test/one.mp3"})) as typeof fetch);
    try {
      await player.play();
      expect(player.getSnapshot().error).toBe("autoplay-blocked");
      expect(add.mock.calls.map(call=>call[0])).toEqual(["click","keydown"]);
      remove.mockClear();
      player.destroy();
      expect(remove.mock.calls.map(call=>call[0])).toEqual(["click","keydown"]);
    } finally {
      player.destroy(); add.mockRestore(); remove.mockRestore();
      if (original) Object.defineProperty(globalThis, "document", original); else Reflect.deleteProperty(globalThis,"document");
    }
  });
  it("both controls share playback when cover metadata or signed URLs differ, including after playlist replacement", async () => {
    const audios: FakeAudio[] = [];
    const shared = createMusicController({ createAudio: () => { const audio = new FakeAudio(); audios.push(audio); return audio as any; }, getStorage: () => null });
    const options = { provider: "custom" as const, defaultMode: "sequence" as const, defaultVolume: .7, playlist: [{id:"one", title:"One", source:"/api/blob/music/one.mp3?expires=100&signature=abc123", cover:"/cover.webp"}, {id:"two",title:"Two",source:"/assets/two.mp3"}] };
    const sidebar = shared.get(options);
    const seen: string[] = [];
    sidebar.subscribe(s => seen.push(`${s.currentTrack?.id}:${s.status}`));
    try {
      await sidebar.play();
      const floating = shared.get({ ...options, playlist: options.playlist.map(t => ({...t,source:t.source.replace("expires=100&signature=abc123", "expires=200&signature=def456"),cover:"/_astro/optimized.webp",coverSizes:"52px"})) });
      expect(floating).toBe(sidebar);
      expect(audios).toHaveLength(1);
      floating.pause();
      expect(sidebar.getSnapshot().status).not.toBe("playing");
      await floating.next();
      expect(sidebar.getSnapshot().currentTrack?.id).toBe("two");
      expect(seen).toContain("two:playing");
      const changed = shared.get({...options,playlist:[{id:"new",title:"New",source:"/assets/new.mp3"}]});
      expect(changed).toBe(sidebar);
      await changed.play();
      expect(seen).toContain("new:playing");
      expect(audios[0].paused).toBe(true);
      expect(audios.filter(a=>!a.paused)).toHaveLength(1);
    } finally { shared.destroy(); }
  });
  it("uses resolved audio, reads the real duration, and stops on failure without skipping through the playlist", async () => {
    const audio = new FakeAudio();
    const player = runtime(audio, (async()=>Response.json({success:true,url:"https://audio.example.test/one.mp3"})) as typeof fetch);
    try {
      await player.play();
      expect(audio.src).toBe("https://audio.example.test/one.mp3");
      audio.duration = 123;
      audio.dispatchEvent(new Event("loadedmetadata"));
      audio.dispatchEvent(new Event("canplay"));
      expect(player.getSnapshot().duration).toBe(123);
      audio.dispatchEvent(new Event("error"));
      expect(player.getSnapshot().status).toBe("error");
      expect(player.getSnapshot().currentIndex).toBe(0);
      expect(audio.src).toBe("");
      await player.next();
      expect(player.getSnapshot().currentIndex).toBe(1);
      expect(player.getSnapshot().status).toBe("playing");
    } finally { player.destroy(); }
  });
  it("an old pending resolver cannot replace a newly selected track", async () => {
    let resolve!: (response: Response) => void;
    const audio = new FakeAudio();
    const pending = new Promise<Response>(r => resolve = r);
    const player = runtime(audio, (()=>pending) as typeof fetch);
    try {
      const oldPlay = player.play();
      await new Promise(r=>setTimeout(r,0));
      await player.select(1);
      resolve(Response.json({success:true,url:"https://audio.example.test/old.mp3"}));
      await oldPlay;
      expect(audio.src).toBe(tracks[1].source);
      expect(player.getSnapshot().currentIndex).toBe(1);
    } finally { player.destroy(); }
  });
});
