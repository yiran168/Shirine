import { getApiBase } from "./api";
export interface EmailSettings { enabled:boolean;recoveryEnabled?:boolean;notificationsEnabled?:boolean;noticeTemplateId?:string;provider:string;sender:string;senderName:string;apiKey:string;hasSecret:boolean;clearSecret?:boolean;domain:string;region:"us"|"eu";accessKeyId?:string;cloudRegion?:string;templateId?:string;templateParams?:string;smtpHost?:string;smtpPort?:number;smtpUser?:string;recipientDaily:number;ipHourly:number;totalDaily:number;providers:{id:string;name:string;docs:string}[] }
async function call(path:string,options:RequestInit={}) {
  const headers=new Headers(options.headers);if(options.body) headers.set("Content-Type","application/json");
  const response=await fetch(`${getApiBase()}/auth${path.startsWith("/security") ? "" : "/email"}${path}`,{...options,headers,credentials:"include",cache:"no-store",signal:AbortSignal.timeout(25000)});
  const result=await response.json();if(!response.ok || !result.success)throw Object.assign(new Error(result.error || "邮件服务暂不可用"), { code: result.code });return result;
}
export type AccountSecurity = {
  userId: number; canChangePassword: boolean; maskedEmail: string;
  verified: boolean; canVerify: boolean; canNotify: boolean;
};
type RequestCode = { purpose: "reset" | "verify"; turnstileToken: string; email?: string; expectedUserId?: number };
export const emailApi = {
  security: (): Promise<AccountSecurity> => call("/security"),
  requestCode: (data: RequestCode): Promise<{ challengeId: string; retryAfter: number; expiresIn: number }> =>
    call("/security/send", { method: "POST", body: JSON.stringify(data) }),
  confirmCode: (data: RequestCode & { challengeId: string; code: string; newPassword?: string }) =>
    call("/security/confirm", { method: "POST", body: JSON.stringify(data) }),
  config: (): Promise<{ enabled: boolean; recoveryEnabled?:boolean }> => call("/config"),
  settings: (): Promise<EmailSettings> => call("/settings"),
  save: (settings: EmailSettings) => call("/settings", { method: "PUT", body: JSON.stringify(settings) }),
  send: (email: string, turnstileToken: string): Promise<{ challengeId: string; retryAfter: number; expiresIn: number }> =>
    call("/send", { method: "POST", body: JSON.stringify({ email, turnstileToken }) }),
};
