import { expect, test } from "bun:test";
import { fetchApi, isSameOriginSubrequest, resolveApiBase, withRenderApi } from "../../client/src/services/ssr-api";

test("concurrent renders never share their backend, fallback origin or visitor context", async () => {
  const initial = resolveApiBase();
  const results = await Promise.all(["first", "second"].map(async name => {
    const origin = "https://" + name + ".example";
    const binding = {
      async fetch(url: string, options: RequestInit) {
        await Promise.resolve();
        const headers = new Headers(options.headers);
        return Response.json({ url, backend: name, cookie: headers.get("cookie"),
          auth: headers.get("authorization"), ip: headers.get("CF-Connecting-IP") });
      },
    };
    const env = { SHIRINE_SERVER: binding, PUBLIC_API_URL: origin + "/api/" };
    return withRenderApi(env, origin, async () => {
      const request = new Request(origin + "/projects/", {
        headers: { cookie: "visitor=" + name, authorization: "viewer", "CF-Connecting-IP": "192.0.2.1" },
      });
      await new Promise(resolve => setTimeout(resolve, name === "first" ? 4 : 1));
      expect(resolveApiBase()).toBe(origin + "/api");
      expect(isSameOriginSubrequest(origin + "/api")).toBe(true);
      const layout = await (await fetchApi("/config/site?view=layout", request))!.json();
      expect(layout).toEqual({ backend: name, url: origin + "/api/config/site?view=layout",
        cookie: "visitor=" + name, auth: "viewer", ip: "192.0.2.1" });
      const feed = await (await fetchApi("posts?public=1"))!.json();
      expect(feed).toEqual({ backend: name, url: origin + "/api/posts?public=1", cookie: null, auth: null, ip: null });
      return layout.backend;
    });
  }));
  expect(results).toEqual(["first", "second"]);
  expect(resolveApiBase()).toBe(initial);
});

test("service binding failures cannot loop back through the same site or retry a write", async () => {
  const origin = "https://test.example";
  const binding = { async fetch() { return new Response(null, { status: 503 }); } };
  await withRenderApi({ API: binding, PUBLIC_API_URL: origin }, origin, async () => {
    expect(await fetchApi("/config/site")).toBeNull();
    expect(await fetchApi("/config/site", new Request(origin))).toBeNull();
  });
  await withRenderApi({ BACKEND: binding, PUBLIC_API_URL: "https://fallback.example" }, origin, async () => {
    expect(await fetchApi("/config/site", undefined, { method: "PUT" })).toBeNull();
    expect(await fetchApi("/config/site", undefined, { signal: AbortSignal.abort() })).toBeNull();
  });
});
