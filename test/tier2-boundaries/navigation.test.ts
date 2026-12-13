import { expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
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
  expect(resolveSiteIcon(null, "material-symbols:link-rounded")).toBe("material-symbols:link-rounded");
  expect(resolvePageKey(new URL("https://example.com/pages/%invalid/"))).toBe("");
});
