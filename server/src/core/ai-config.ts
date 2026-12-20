import type { Env } from "../types";
import { seal, unseal } from "./oauth-config";

const defaultEndpoint = "https://api.openai.com/v1";
const defaultModel = "gpt-4o-mini";
const mask = "••••••••";
type SavedAI = { enabled?: boolean; apiUrl?: string; apiKey?: string; encryptedKey?: string; model?: string };
type Input = Record<string, unknown>;

export class AIInputError extends Error {}

function endpoint(value: unknown) {
  const message = "请使用公网 HTTPS 接口地址，不能包含密钥、查询参数或本地地址";
  if (typeof value !== "string" || value.length > 512 || /[?#\\\r\n]/.test(value)) throw new AIInputError(message);
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new AIInputError(message); }
  const host = url.hostname;
  if (
    url.protocol !== "https:" || url.username || url.password || url.port ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) || /^\d+(?:\.\d+)+$/.test(host) ||
    /(?:^|\.)(localhost|local|internal|lan|home|test|invalid|localdomain|onion|arpa)$/.test(host) ||
    !/^\/[a-zA-Z0-9_.~@:/+-]*$/.test(url.pathname)
  ) throw new AIInputError(message);
  return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/(?:chat\/completions|models)$/, "").replace(/\/+$/, "");
}

function modelName(value: unknown) {
  if (typeof value !== "string" || value.length > 180 || /[\u0000-\u001f]/.test(value)) {
    throw new AIInputError("请检查模型名称");
  }
  return value.trim() || defaultModel;
}

export async function savedAI(env: Env): Promise<SavedAI> {
  const row = await env.DB.prepare("SELECT value FROM system_configs WHERE key='ai_config'").first<{value: string}>();
  if (!row) return {};
  const saved = JSON.parse(row.value);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new AIInputError("AI 配置格式无效");
  return saved;
}

function suppliedKey(value: unknown) {
  if (value == null || value === mask || value === "") return "";
  if (typeof value !== "string" || value.length > 4096 || !/^[\x21-\x7e]+$/.test(value.trim())) {
    throw new AIInputError("请检查 AI 密钥格式");
  }
  return value.trim();
}

function checkBinding(saved: SavedAI, base: string) {
  if ((saved.apiKey || saved.encryptedKey) && endpoint(saved.apiUrl || defaultEndpoint) !== base) {
    throw new AIInputError("接口地址已更改，请填写对应的新密钥，或先清除原密钥");
  }
}

export function hasAIUpdate(body: Input) {
  return ["aiEnabled", "aiApiUrl", "aiApiKey", "aiModel", "ai_config", "clearAiApiKey"].some(key => key in body);
}

// The caller reads the same version it conditionally replaces after validation.
export async function prepareAIUpdate(env: Env, body: Input, saved: SavedAI): Promise<SavedAI> {
  const nested = (body.ai_config || {}) as Input;
  const enabled = body.aiEnabled ?? nested.enabled ?? saved.enabled ?? true;
  if (typeof enabled !== "boolean") throw new AIInputError("请检查 AI 写作助手开关");
  const rawUrl = body.aiApiUrl ?? nested.apiUrl ?? saved.apiUrl;
  const apiUrl = endpoint(rawUrl || defaultEndpoint);
  const model = modelName(body.aiModel ?? nested.model ?? saved.model ?? defaultModel);
  if (body.clearAiApiKey === true) return { enabled: false, apiUrl, model };
  const key = suppliedKey(body.aiApiKey ?? nested.apiKey);
  if (!key) {
    checkBinding(saved, apiUrl);
    if (saved.encryptedKey) return { enabled, apiUrl, model, encryptedKey: saved.encryptedKey };
  }
  const secret = key || suppliedKey(saved.apiKey);
  return { enabled, apiUrl, model, encryptedKey: secret ? await seal(secret, env, "ai:" + apiUrl) : undefined };
}

export function aiDestination(saved: SavedAI) {
  const apiUrl = endpoint(saved.apiUrl || defaultEndpoint);
  return { apiUrl, model: modelName(saved.model || defaultModel), configured: saved.enabled !== false && !!(saved.encryptedKey || saved.apiKey) };
}

export async function resolveAI(env: Env, input: Input, snapshot?: SavedAI) {
  const saved = snapshot ?? await savedAI(env);
  if (saved.enabled === false) throw new AIInputError("AI 写作助手已暂停，请在系统设置中启用并保存");
  const apiUrl = endpoint(input.apiUrl || saved.apiUrl || defaultEndpoint);
  const model = modelName(input.model || saved.model || defaultModel);
  let apiKey = suppliedKey(input.apiKey);
  if (!apiKey) {
    checkBinding(saved, apiUrl);
    if (saved.encryptedKey) {
      try { apiKey = await unseal(saved.encryptedKey, env, "ai:" + apiUrl); }
      catch { throw new AIInputError("AI 密钥无法解密，请重新保存密钥"); }
    } else {
      // Legacy plaintext is migrated by the next settings save.
      apiKey = suppliedKey(saved.apiKey);
    }
  }
  if (!apiKey) throw new AIInputError("请先在系统设置中保存 AI 接口和密钥");
  return { apiUrl, apiKey, model };
}
