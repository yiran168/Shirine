import { expect, test } from "bun:test";
import { sitemapResponse, sitemapUrls } from "../../client/src/utils/sitemap";
import { GET as robots } from "../../client/src/pages/robots.txt";
import { includeInTextIndex } from "../../client/src/utils/llms-utils";
import { TestEnvironment } from "../helpers/test-env";

const site = new URL("https://blog.example/sitemap-index.xml?lang=ja");

test("text exports keep public metadata and exclude locked or opt-out entries", () => {
  const config = { enable: true, generateFull: true, excludeTags: ["private"], excludeCategories: ["journal"] };
  const include = (data: object) => includeInTextIndex({ data } as any, config);
  expect(include({ permissionType: "public", tags: ["photo"] })).toBe(true);
  expect(include({ draft: false, hasMemberContent: true })).toBe(true);
  for (const data of [
    { draft: true }, { requiresPassword: true }, { password: "probe" },
    { permissionType: "login_required" }, { permissionType: "points_required", isUnlocked: true },
    { isUnlocked: false }, { category: "journal" }, { tags: ["public", "private"] },
  ]) expect(include(data)).toBe(false);
});

test("the public sitemap drops drafts, gated content, repeated routes and external links", async () => {
  const env = new TestEnvironment();
  try {
    const permissions = [
      { slug: "welcome" }, { slug: "private", draft: 1 }, { slug: "signed-in", permissionType: "login_required" },
      { slug: "purchased", permissionType: "points_required" }, { slug: "password", password: "example" },
    ];
    for (const item of permissions) {
      await env.createPost(item);
      await env.createAlbum(item);
    }
    const posts = (await env.requestJson("/api/posts?view=metadata")).data.data;
    const albums = (await env.requestJson("/api/albums")).data.data;
    const urls = sitemapUrls(site, [
      { name: "Home", url: "/" }, { name: "External", url: "https://example.org", external: true },
      { name: "More", children: [{ name: "About", url: "/about/" }, { name: "About again", url: "/about/" }] },
      { name: "Admin", url: "/admin/" }, { name: "Unrelated", url: "//unrelated.example" },
    ], [
      ...posts.map((data: any) => ({ url: "/posts/" + data.slug + "/", data })),
      { url: "/posts/unpublished/", data: { draft: true } },
      { url: "/posts/unlocked/", data: { isUnlocked: true, permissionType: "points_required" } },
      { url: "/posts/hidden/", data: { encrypted: true } },
      { url: "/posts/broken/", data: { isUnlocked: false } },
      { url: "/posts/中文&测试/", data: {} },
    ], [...albums.map((album: any) => ({ ...album, id: album.slug })), { id: "hidden", protected: true }]);
    expect(urls.map(url => decodeURI(new URL(url).pathname))).toEqual([
      "/", "/about/", "/categories/", "/tags/", "/rss/", "/atom/", "/posts/welcome/", "/posts/中文&测试/", "/albums/welcome/",
    ]);
    const xml = await sitemapResponse(site, urls, "0").text();
    expect(xml).toContain("&amp;");
    expect(xml).not.toContain("?lang=");
    expect(xml).not.toContain("hidden");
  } finally {
    env.close();
  }
});

test("robots and sitemap index use the active hostname and paginate without gaps", async () => {
  const result = await robots({ url: new URL("/robots.txt", site) } as any);
  expect(await result.text()).toContain("Sitemap: https://blog.example/sitemap-index.xml");
  const urls = Array.from({ length: 5001 }, (_, i) => new URL("/posts/" + i + "/", site).href);
  const index = await sitemapResponse(site, urls, "index").text();
  expect(index).toContain("<loc>https://blog.example/sitemap-0.xml</loc>");
  expect(index).toContain("<loc>https://blog.example/sitemap-1.xml</loc>");
  const first = await sitemapResponse(site, urls, "0").text();
  const last = await sitemapResponse(site, urls, "1").text();
  expect(first).toContain(urls[4999]);
  expect(first).not.toContain(urls[5000]);
  expect(last).toContain(urls[5000]);
  expect(last).not.toContain(urls[4999]);
  for (const number of ["2", "-1", "01", "bad"]) expect(sitemapResponse(site, urls, number).status).toBe(404);
});

test("site configuration does not publish the sample hostname as the deployment URL", async () => {
  const env = new TestEnvironment();
  try {
    const config = async (host: string) => (await env.requestJson("https://" + host + "/api/config/site")).data.data.site.site;
    expect(await config("blog.example")).toBe("https://blog.example");
    expect(await config("shirine-internal")).toBe("");
    const set = (site: string) => env.d1.prepare("INSERT OR REPLACE INTO site_configs VALUES ('site', ?, 0)")
      .bind(JSON.stringify({ site })).run();
    await set("https://shirine.pages.dev");
    expect(await config("preview.example")).toBe("https://preview.example");
    await set("https://my-site.example");
    expect(await config("preview.example")).toBe("https://my-site.example");
  } finally {
    env.close();
  }
});
