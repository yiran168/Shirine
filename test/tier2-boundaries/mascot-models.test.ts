import { expect, test } from "bun:test";
import { createTestEnv } from "../helpers/test-env";
import { defaultMascotLibrary, defaultMascotModel, isMascotSample, mascotLibraryIssue, mascotPath, readMascotLibrary } from "../../shared/mascot-models";

const customs = [{ name: "Shizuku", url: "/pio/shizuku/index.json" }, { name: "Test", url: "https://models.example.net/2/model.json?v=1" }];
const old = "https://cdn.jsdelivr.net/gh/fghrsh/live2d_api/model/shizuku/index.json";
test("retired model addresses are replaced without removing custom models with the same name", () => {
  const library = defaultMascotLibrary();
  expect(library.map(m => m.name)).toEqual(["NOIR", "Hiyori", "Mao"]);
  expect(library.map(m => isMascotSample(m.url))).toEqual([false, true, true]);
  expect(readMascotLibrary(undefined)).toEqual(library);
  expect(readMascotLibrary([...customs, { url: old }, ...customs])).toEqual([library[0], ...customs, ...library.slice(1)]);
  expect(readMascotLibrary([])).toEqual([library[0]]);
  expect(readMascotLibrary(customs)).toEqual([library[0], ...customs]);
  expect(mascotLibraryIssue([...library, ...customs])).toBeNull();
  expect(mascotLibraryIssue([{ name: "  ", url: defaultMascotModel }])).toBe("name");
  expect(mascotLibraryIssue([{ name: "ok", url: old }])).toBe("path");
  expect(mascotLibraryIssue([...customs, {name:"copy", url: " " + customs[1].url}])).toBe("duplicate");
});

test("only public manifest addresses are accepted for the client renderer", () => {
  for (const url of [...defaultMascotLibrary(), ...customs].map(m => m.url)) expect(mascotPath(" "+url+" ")).toBe(url);
  for (const url of [undefined, "", "/api/upload/model.json", "/%61pi/model.json", "//outside.invalid/m.json",
    "data:text/html,example", "https://@models.example/m.json", "https://user:secret@models.example/m.json",
    "https://localhost./m.json", "http://models.example/m.json", "https://site.r2.cloudflarestorage.com/m.json",
    "https://site.r2.cloudflarestorage.com./m.json", "https://models.example/m.json?X-Amz-Signature=test",
    "/pio/model.json?v=1&token=test", "/pio/image.webp", "/pio/a.json#example", old]) expect(mascotPath(url)).toBeNull();
});

test("switching the model is admin-only, supports partial updates and keeps other library entries private", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const headers = { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" };
  const put = (body: object) => env.requestJson("/api/config/system", { method: "PUT", headers, body: JSON.stringify(body) });
  const read = async () => (await env.requestJson("/api/config/system")).data.data;
  const settings = async () => (await env.requestJson("/api/config/system/admin", { headers })).data.data;
  expect((await env.requestJson("/api/config/system/admin")).status).toBe(401);
  expect((await env.requestJson("/api/config/system", {method:"PUT", body: JSON.stringify({ live2dModel: customs[0].url })})).status).toBe(401);
  expect((await put({live2dModel: customs[0].url, live2dModels: customs, live2dAdminEnable: false,
    live2dLang: "ja", live2dQuotes:"hi\nthere"})).status).toBe(200);
  expect(await read()).toMatchObject({ live2dModel: customs[0].url, live2dAdminEnabled: false,
    live2dLang: "ja", live2dQuotes: ["hi","there"] });
  expect(JSON.stringify(await read())).not.toContain(customs[1].url);
  expect(await read()).not.toHaveProperty("live2dModels");
  expect((await settings()).live2dModels).toEqual([defaultMascotLibrary()[0], ...customs]);
  expect((await put({key:"live2d", value: {model:customs[1].url}})).status).toBe(200);
  expect((await put({live2d:{guestEnabled: false}})).status).toBe(200);
  expect(await read()).toMatchObject({live2dModel:customs[1].url,live2dGuestEnabled:false,live2dAdminEnabled:false,
    live2dLang:"ja",live2dQuotes:["hi","there"]});
  expect((await put({ live2dModels: customs.slice(0,1) })).status).toBe(200);
  expect((await read()).live2dModel).toBe(defaultMascotModel);
  const before = await settings();
  for (const data of [{live2dModel:old}, {key:"live2d",value: {model: "/private.json?token=test"}},
    {live2d: {models:[customs[0], customs[0]]}}, {live2dModels:[{name:"",url:defaultMascotModel}]}]) {
    const res = await put({...data, checkinFixedPoints:999});
    expect(res.status).toBe(400);
    expect(res.data.code).toBe("INVALID_MASCOT");
  }
  expect(await settings()).toEqual(before);
});
