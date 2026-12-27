import { expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { sitemapUrls } from "../../client/src/utils/sitemap";
import { navigationWithPages, resolvePageKey, resolveSiteIcon } from "../../client/src/utils/nav-utils";

test("navigation only returns published metadata for both guests and admins", async () => {
  const env = new TestEnvironment();
  try {
    const { cookie } = await env.createSuperadmin();
    for (const slug of ["about", "draft", "devices", "skills", "projects", "gallery"]) {
      await env.d1.prepare(
        "INSERT INTO pages (slug,title,content,draft,created_at) VALUES (?,?,'long body',?,1)",
      ).bind(slug, slug, slug === "draft" ? 1 : 0).run();
    }
    for (const headers of [new Headers(), new Headers({ Cookie: cookie })]) {
      const { data } = await env.requestJson("/api/pages?view=navigation", { headers });
      expect(data.data).toEqual([
        { slug: "gallery", title: "gallery", icon: "" },
        { slug: "about", title: "about", icon: "" },
      ]);
    }
    const adminPages = await env.requestJson("/api/pages", { headers: { Cookie: cookie } });
    expect(adminPages.data.data.map((page: any) => page.slug)).toEqual(["gallery", "draft", "about"]);
    expect(adminPages.data.data[0].content).toBe("long body");
  } finally {
    env.close();
  }
});

test("menus preserve built-ins, use known icons and highlight encoded slugs", () => {
  const links = [{ pageKey: "more", name: "More", children: [
    { pageKey: "timeline", name: "Timeline" },
    { pageKey: "about", name: "About", icon: "material-symbols:link-rounded" },
    { pageKey: "github", name: "GitHub" },
  ] }];
  const children = navigationWithPages(links, [
    { slug: "about", title: "About us", icon: "nonexistent:icon" },
    { slug: "音楽", title: "Music", icon: "unknown" },
  ])[0].children!;
  expect(children.map((child) => child.name)).toEqual(["Timeline", "Music", "About us", "GitHub"]);
  expect(links[0].children[1].name).toBe("About");
  expect(children[2].icon).toBe("material-symbols:link-rounded");
  expect(children[1].icon).toBe("material-symbols:article-outline-rounded");
  expect(resolvePageKey(new URL(children[1].url!, "https://example.com"))).toBe("page-音楽");
  expect(resolveSiteIcon(" material-symbols:link-rounded ")).toBe("material-symbols:link-rounded");
  expect(resolveSiteIcon("simple-icons:java")).toBe("simple-icons:openjdk");
  expect(resolveSiteIcon("material-symbols:smartphone-rounded")).toBe("material-symbols:smartphone");
  expect(resolveSiteIcon("material-symbols:push-pin-rounded")).toBe("material-symbols:keep-rounded");
  for (const invalid of ["__proto__:x", "simple-icons:constructor", "simple-icons:rust:x", "fa6-solid:eye:", "bad"]) {
    expect(resolveSiteIcon(invalid, "fallback")).toBe("fallback");
  }
  expect(resolveSiteIcon(null, "material-symbols:link-rounded")).toBe("material-symbols:link-rounded");
  expect(resolvePageKey(new URL("https://example.com/pages/%invalid/"))).toBe("");
});

test("a local page named github keeps its own position, destination and sitemap entry", () => {
  const site = new URL("https://example.org");
  const labels = [
    { pageKey: "home", name: "Home", url: "/" },
    { pageKey: "more", name: "More", children: [
      { pageKey: "about", name: "About", url: "/about/" },
      { pageKey: "github", name: "GitHub", url: "https://github.com/example", external: true },
    ] },
  ];
  const links = navigationWithPages(labels, [
    { slug: "github", title: "My notes" }, { slug: "about", title: "Who I am" },
  ], [{ key: "home" }, { key: "page-github" }, { key: "more" }, { key: "github", group: "more" }]);
  expect(links[1]).toMatchObject({ name: "My notes", pageKey: "page-github", url: "/pages/github/" });
  expect(links[2].children?.[0]).toMatchObject(labels[1].children![1]);
  expect(links[2].children?.[1]).toMatchObject({ name: "Who I am", url: "/about/" });
  expect(resolvePageKey(new URL(links[1].url!, site))).toBe("page-github");
  const sitemap = sitemapUrls(site, links, [], []);
  expect(sitemap).toContain("https://example.org/pages/github/");
  expect(sitemap).toContain("https://example.org/about/");
  expect(sitemap).not.toContain("https://github.com/example");
});

test("filters, detail links and back navigation keep the parent menu active", () => {
  for (const [path, key] of [
    ["/", "home"], ["/page/3/", "home"], ["/archive/?category=one", "archive"],
    ["/archive/?tag=two", "archive"], ["/categories/", "categories"], ["/tags/", "tags"],
    ["/moments/?tag=two", "moments"], ["/moments/17/?category=one", "moments"],
    ["/albums/diary/?tag=two", "albums"], ["/devices/?category=work", "devices"],
    ["/projects/?tag=test", "projects"], ["/posts/hello/?category=x", ""],
    ["/pages/旅行/?tag=two", "page-旅行"], ["/pages/not/a-page", ""], ["/moments-preview/", ""],
  ]) {
    const resolved = new URL(path, "https://example.com");
    expect(resolvePageKey(resolved), path).toBe(key);
    expect(resolvePageKey(new URL("/blog" + path, resolved), "/blog/"), path).toBe(key);
  }
  expect(resolvePageKey(new URL("https://example.com/blogarchive"), "/blog")).toBe("");
});
