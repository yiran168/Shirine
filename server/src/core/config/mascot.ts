import { defaultMascotModel, mascotPath, readMascotLibrary } from "../../../../shared/mascot-models";
import { defaultSystemConfig } from "./defaults";

export function readActiveMascot(value: any) {
  const fallback = defaultSystemConfig.live2d;
  const lines = value?.quotes;
  return {
    guestEnabled: (value?.guestEnabled ?? value?.guestEnable) !== false,
    adminEnabled: (value?.adminEnabled ?? value?.adminEnable) !== false,
    model: mascotPath(value?.model) || defaultMascotModel,
    lang: ["zh_CN", "zh_TW", "en", "ja"].includes(value?.lang) ? String(value.lang) : fallback.lang,
    quotes: Array.isArray(lines) ? lines.filter((line): line is string => typeof line === "string")
      : typeof lines === "string" ? lines.split("\n").map(s => s.trim()).filter(Boolean) : fallback.quotes,
  };
}

export function readMascotSettings(value: any) {
  return { ...readActiveMascot(value), models: readMascotLibrary(value?.models) };
}

// Check the complete model submission before writing any of the other settings.
// Older clients can send the domain as a nested object or a key/value pair.
export function mascotUpdate(body: Record<string, any>) {
  const fields = ["live2dModel", "live2dModels", "live2dGuestEnable", "live2dAdminEnable", "live2dLang", "live2dQuotes"];
  if (fields.some(key => key in body)) {
    return {
      model: body.live2dModel, models: body.live2dModels, lang: body.live2dLang, quotes: body.live2dQuotes,
      guestEnabled: body.live2dGuestEnable, adminEnabled: body.live2dAdminEnable,
    };
  }
  if (body.key !== "live2d" && !("live2d" in body)) return null;
  const obj = body.key === "live2d" ? body.value : body.live2d;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { model: "" };
  return {
    model: obj.model, models: obj.models, lang: obj.lang, quotes: obj.quotes,
    guestEnabled: obj.guestEnabled ?? obj.guestEnable, adminEnabled: obj.adminEnabled ?? obj.adminEnable,
  };
}
