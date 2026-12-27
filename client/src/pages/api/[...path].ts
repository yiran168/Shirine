import { releaseHeader, releaseInfo } from "../../../../shared/deployment";
import { apiBinding } from "../../services/ssr-api";
import type { APIRoute } from "astro";

export const prerender = false;

/**
 * Astro SSR API Proxy Handler (V10-P0-18).
 * Solves the Pages frontend vs Workers API domain separation dilemma:
 * Relative requests like <img src="/api/blob/key"> or client fetch("/api/...")
 * made to the frontend domain are transparently forwarded to the Workers backend.
 */
export const ALL: APIRoute = async ({ request, params, locals }) => {
  const runtimeEnv = (locals as any)?.runtime?.env || {};
  const configuredBase = (
    runtimeEnv.PUBLIC_API_URL ||
    import.meta.env.PUBLIC_API_URL ||
    (import.meta.env.PROD ? "" : "http://localhost:11498/api")
  ).replace(/\/+$/, "");

  const incomingUrl = new URL(request.url);
  // Keep the encoded object key intact. Decoding %23 or %3F here would change
  // the target path and break the signature on the way to the Worker.
  const rawPath = incomingUrl.pathname.startsWith("/api/")
    ? incomingUrl.pathname.slice(5)
    : (params.path || "");
  const cleanPath = rawPath.replace(/^\/+|\/+$/g, "");
  const isSameHost = configuredBase && (() => {
    try {
      return new URL(configuredBase).origin === incomingUrl.origin;
    } catch {
      return false;
    }
  })();

  function responseHeaders(res: Response) {
    const headers = new Headers(res.headers);
    // Match the Worker gate. No version information on guest or non-owner requests.
    if (cleanPath === "admin/deployment" && request.method === "GET" && res.status === 200) {
      headers.set(releaseHeader, JSON.stringify(releaseInfo(runtimeEnv.SHIRINE_RELEASE)));
    }
    return headers;
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  // 1. Service Binding proxy fallback on Cloudflare Pages
  const serviceBinding = apiBinding(runtimeEnv);
  if (serviceBinding && typeof serviceBinding.fetch === "function") {
    const targetUrl = cleanPath
      ? `${incomingUrl.origin}/api/${cleanPath}${incomingUrl.search}`
      : `${incomingUrl.origin}/api${incomingUrl.search}`;
    const forwardHeaders = new Headers(request.headers);
    forwardHeaders.delete("host");

    const init: RequestInit = {
      method: request.method,
      headers: forwardHeaders,
      redirect: "manual",
      signal: request.signal,
    };
    if (hasBody) {
      init.body = request.body;
      // @ts-ignore Node/Cloudflare duplex streaming support
      init.duplex = "half";
    }

    try {
      const upstreamRes = await serviceBinding.fetch(targetUrl, init);
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: responseHeaders(upstreamRes),
      });
    } catch {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Cloudflare Pages 无法通过服务绑定连接到 Shirine 后端 Worker",
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  if (!configuredBase || isSameHost) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "后端 API 地址未配置。请在 Cloudflare Pages 控制台设置 PUBLIC_API_URL 环境变量 (例如: https://shirine-server.<subdomain>.workers.dev/api) 或绑定 SHIRINE_SERVER 服务。",
        code: "MISSING_PUBLIC_API_URL",
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  // 2. HTTP proxy forwarding
  const apiBase = configuredBase.endsWith("/api") ? configuredBase : `${configuredBase}/api`;
  const targetUrl = cleanPath
    ? `${apiBase}/${cleanPath}${incomingUrl.search}`
    : `${apiBase}${incomingUrl.search}`;

  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.delete("host");
  // Node fetch decodes HTTP responses but keeps their original encodings.
  // Request identity for this hop. The edge can still compress the response.
  forwardHeaders.set("Accept-Encoding", "identity");

  const init: RequestInit = {
    method: request.method,
    headers: forwardHeaders,
    redirect: "manual",
  };

  if (hasBody) {
    init.body = request.body;
    // @ts-ignore Node/Cloudflare duplex streaming support
    init.duplex = "half";
  }
  // Long-form workbench generation can take 90 seconds before returning JSON.
  const timeout = cleanPath === "admin/ai/generate" || cleanPath === "upload" || cleanPath.startsWith("upload/resume") ? 180000
    : cleanPath.startsWith("admin/editions/health/") ? 105000
    : cleanPath === "admin/editions/check" ? 90000
    : cleanPath === "admin/workbench/jobs" && request.method === "POST" ? 105000
    : /^auth\/oauth\/[a-z]+\/callback$/.test(cleanPath) ? 60000 : cleanPath === "auth/email/send" ? 25000 : 15000;
  // Bound time to first response without terminating long-running media streams.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeout);
  init.signal = AbortSignal.any([request.signal, deadline.signal]);

  try {
    const upstreamRes = await fetch(targetUrl, init);
    const headers = responseHeaders(upstreamRes);
    // Some HTTP origins compress even when asked for identity. Only the local
    // fetch runtime needs correction. Workers can pass compressed streams on.
    if (!import.meta.env.PROD && upstreamRes.body &&
        /^(?:gzip|x-gzip|br|deflate)$/i.test(headers.get("Content-Encoding") || "")) {
      headers.delete("Content-Encoding");
      headers.delete("Content-Length");
    }
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers,
    });
  } catch {
    return new Response(
      JSON.stringify({
        success: false,
        error: "无法连接到 Shirine 后端 API 代理端点",
      }),
      {
        status: 502,
        headers: { "Content-Type": "application/json" },
      }
    );
  } finally {
    clearTimeout(timer);
  }
};
