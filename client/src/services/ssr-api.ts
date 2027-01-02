import { AsyncLocalStorage } from "node:async_hooks";
import { normalizeApiUrl } from "./api-url";

type ApiBinding = { fetch(input: string, init: RequestInit): Promise<Response> };
type ApiEnvironment = {
  SHIRINE_SERVER?: ApiBinding;
  BACKEND?: ApiBinding;
  API?: ApiBinding;
  PUBLIC_API_URL?: string;
};
type RenderApi = { binding?: ApiBinding; base: string; origin: string };
const renders = new AsyncLocalStorage<RenderApi>();

export function apiBinding(env?: ApiEnvironment) {
  const binding = env?.SHIRINE_SERVER || env?.BACKEND || env?.API;
  if (typeof binding?.fetch === "function") return binding;
}

// Public feeds need the render's backend even when deliberately omitting
// the visitor request. Never store a cookie, authorization header or IP here.
export function withRenderApi<T>(env: ApiEnvironment | undefined, origin: string, render: () => T): T {
  const base = normalizeApiUrl(env?.PUBLIC_API_URL || import.meta.env.PUBLIC_API_URL);
  return renders.run({ binding: apiBinding(env), base, origin }, render);
}

export function needsLiveContent(): boolean {
  const api = renders.getStore();
  return Boolean(import.meta.env.PROD && (api?.binding || api?.base || import.meta.env.PUBLIC_API_URL));
}

export function isSameOriginSubrequest(apiUrl: string, request?: Request): boolean {
  const origin = request ? new URL(request.url).origin : renders.getStore()?.origin;
  if (!origin) return false;
  try { return new URL(apiUrl).origin === origin; } catch { return false; }
}

export function resolveApiBase(): string {
  const configured = renders.getStore()?.base || normalizeApiUrl(import.meta.env.PUBLIC_API_URL);
  if (configured) return configured;
  if (!import.meta.env.PROD) return "http://127.0.0.1:11498/api";
  return "";
}

function apiHeaders(request: Request | undefined, init: RequestInit, internal: boolean) {
  const headers = new Headers(init.headers);
  headers.delete("host");
  for (const name of ["cookie", "authorization"]) {
    const value = request?.headers.get(name);
    if (value && !headers.has(name)) headers.set(name, value);
  }
  const ip = request?.headers.get("CF-Connecting-IP");
  if (internal && ip) headers.set("CF-Connecting-IP", ip);
  else headers.delete("CF-Connecting-IP");
  return headers;
}

/** Service binding first. The configured HTTP origin is a fallback for reads. */
export async function fetchApi(endpoint: string, request?: Request, init: RequestInit = {}): Promise<Response | null> {
  const path = endpoint.startsWith("/") ? endpoint : "/" + endpoint;
  // The preview gets editor credentials only for its permission-checked
  // detail request. Render sidebars and navigation as a public visitor.
  if(request&&/^\/admin\/reader-preview\/?$/.test(new URL(request.url).pathname)&&!/^\/(?:posts|albums)\/\d+\?by=id&asReader=/.test(path))request=undefined;
  const api = renders.getStore();
  const signal = init.signal || AbortSignal.timeout(3500);
  if (api?.binding) {
    try {
      const origin = request ? new URL(request.url).origin : api.origin;
      const result = await api.binding.fetch(origin + "/api" + path, {
        ...init, headers: apiHeaders(request, init, true), signal,
      });
      if (result.status < 500) return result;
      // Release the failed binding response before a possible HTTP fallback.
      if (result.body) void result.body.cancel().catch(() => {});
    } catch { /* fall back only within the original request budget */ }
    if (signal.aborted || (init.method && !["GET", "HEAD"].includes(init.method))) return null;
  }
  const base = resolveApiBase();
  if (!base || isSameOriginSubrequest(base, request) || signal.aborted) return null;
  try {
    return await fetch(base + path, { ...init, headers: apiHeaders(request, init, false), signal });
  } catch {
    return null;
  }
}
