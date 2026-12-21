import { defineMiddleware } from "astro:middleware";
import { normalizeUiLanguage } from "./i18n/translation";
import { withRequestLanguage } from "./utils/request-language";
import { getDynamicSiteConfig } from "./utils/dynamic-config";
import { getNavigationPages, getPostMetadata, getPublishedMomentCount } from "./utils/content-utils";
import { getPublicSystemConfig } from "./utils/system-config";
import { sidebarConfig } from "./config/sidebarConfig";

export const onRequest = defineMiddleware(async (context, next) => {
  const runtimeEnv = (context.locals as any)?.runtime?.env;
  if (runtimeEnv) {
    const binding = runtimeEnv.SHIRINE_SERVER || runtimeEnv.BACKEND || runtimeEnv.API;
    if (binding && typeof binding.fetch === "function") {
      (globalThis as any).__SHIRINE_SERVICE_BINDING__ = binding;
    }
    if (runtimeEnv.PUBLIC_API_URL && !import.meta.env.PUBLIC_API_URL) {
      (globalThis as any).__SHIRINE_RUNTIME_API_URL__ = runtimeEnv.PUBLIC_API_URL;
    }
  }

  // These endpoints neither render the layout nor use a visitor language.
  if (context.url.pathname.startsWith("/api/") ||
      /^\/(?:robots\.txt|sitemap-(?:index|\d+)\.xml)$/.test(context.url.pathname)) return next();

  // The first render used to wait for each outer layout in turn. Start the
  // independent reads together. Each consumer shares only this Request's
  // promise, including its cookie and access checks, never a cached HTML page.
  const request = context.request;
  const path = context.url.pathname;
  const fullPage = request.method === "GET" && request.headers.get("X-Requested-With") !== "swup";
  const admin = /^\/admin(?:\/|$)/.test(path);
  if (fullPage && /^\/admin\/?$/.test(path)) void getPublicSystemConfig(request);
  if (fullPage && (path === "/" || /^\/(?:page|posts|albums|archive|moments)(?:\/|$)/.test(path))) {
    void getDynamicSiteConfig(request);
    void getNavigationPages(request);
    void getPublicSystemConfig(request);
    void getPostMetadata(request);
    if (sidebarConfig.enable && sidebarConfig.components.some(item => item.type === "stats" && item.enable)) {
      void getPublishedMomentCount(request);
    }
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
    const response = await next();
    if (response.headers.get("Content-Type")?.includes("text/html")) {
      // HTML embeds permission state and can change immediately after publishing
      // or unlocking. Static assets retain their independent cache policy.
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.append("Vary", "Cookie");
      response.headers.append("Vary", "X-Requested-With");
    }
    return response;
  });
});
