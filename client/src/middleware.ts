import { defineMiddleware } from "astro:middleware";
import { normalizeUiLanguage } from "./i18n/translation";
import { withRequestLanguage } from "./utils/request-language";
import { getDynamicSiteConfig } from "./utils/dynamic-config";
import { getNavigationPages, getPublishedMomentCount } from "./utils/content-utils";
import { getPostMetadata } from "./services/post-reader";
import { visitPolicy } from "./services/reader-api";
import { getPublicSystemConfig } from "./utils/system-config";
import { sidebarConfig } from "./config/sidebarConfig";
import { withRenderApi } from "./services/ssr-api";
import { startReaderDocument } from "./services/reader-api";
import { renderPlan } from "./services/render-plan";

export const onRequest = defineMiddleware((context, next) =>
  withRenderApi((context.locals as any)?.runtime?.env, context.url.origin, async () => {
    const request = context.request;
    const plan = renderPlan(request);
    if (plan === "passthrough") return next();
    const started = performance.now();
    const admin = plan === "admin";
    if (admin && request.method === "GET" && /^\/admin\/?$/.test(context.url.pathname)) void getPublicSystemConfig(request);
    if (plan === "reader") {
      // Keep the authenticated index separate and launch both reads before
      // resolving the language. The full layout consumes the index on every route.
      const stats = sidebarConfig.enable && sidebarConfig.components.some(item => item.type === "stats" && item.enable);
      startReaderDocument(request, stats);
      void getDynamicSiteConfig(request);
      void getNavigationPages(request);
      void getPublicSystemConfig(request);
      void getPostMetadata(request);
      if (stats) void getPublishedMomentCount(request);
    }

    const cookieLang = normalizeUiLanguage(context.cookies.get("shirine_lang")?.value);
    const queryLang = normalizeUiLanguage(context.url.searchParams.get("lang"));
    // AdminEntry chooses its own locale. A public site lookup here would block
    // the shell twice when Astro rewrites a direct AI or writing request.
    const adminLang = admin && normalizeUiLanguage(context.cookies.get("shirine_admin_lang")?.value);
    let lang = queryLang || adminLang || cookieLang || (admin ? "zh_CN" : undefined);
    if (!lang) {
      try {
        const { site } = await getDynamicSiteConfig(context.request);
        lang = normalizeUiLanguage(site?.lang) || "zh_CN";
      } catch {
        lang = "zh_CN";
      }
    }

    if (queryLang && queryLang !== cookieLang) {
      try {
        context.cookies.set("shirine_lang", queryLang, {
          path: "/",
          maxAge: 31536000,
          sameSite: "lax",
        });
      } catch {}
    }

    context.locals.lang = lang;
    return withRequestLanguage(lang, async () => {
      if (!admin) {
        // Partial visits and feeds already request the lightweight layout.
        // Its policy avoids an extra API request for each exported page.
        const policy = await (plan === "reader" ? getPublicSystemConfig(request) : visitPolicy(request));
        if (policy?.maintenance) {
          return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shirine</title><main style="margin:20vh auto;max-width:34rem;padding:2rem;font:1rem/1.8 system-ui;color:#244467"><b>Shirine</b><h1>站点维护中</h1><p>请稍后再访问。<br>Scheduled maintenance. Please check back later.</p><a href="/admin/">管理后台</a></main>',{status:503,headers:{"content-type":"text/html;charset=utf-8","retry-after":"600","cache-control":"no-store"}});
        }
      }
      const response = await next();
      if (response.headers.get("Content-Type")?.includes("text/html")) {
        // HTML embeds permission state and can change immediately after publishing
        // or unlocking. Static assets retain their independent cache policy.
        response.headers.set("Cache-Control", "private, no-store");
        // A rewrite through /admin/ or /404/ visits this middleware twice.
        // Retain existing dimensions and report only the outer elapsed time.
        const vary = (response.headers.get("Vary") ?? "").toLowerCase().split(",").map(v => v.trim());
        for (const name of ["Cookie", "X-Requested-With"]) {
          if (!vary.includes("*") && !vary.includes(name.toLowerCase())) response.headers.append("Vary", name);
        }
        // Only the aggregate elapsed time belongs in browser diagnostics.
        // Do not expose upstream URLs, query timings or session identifiers.
        const elapsed = Math.max(0, Math.round(performance.now() - started));
        response.headers.set("Server-Timing", "shirine;dur=" + elapsed);
      }
      return response;
    });
  }),
);
