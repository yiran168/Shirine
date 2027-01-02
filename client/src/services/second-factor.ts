import { request } from "./api";
import { getCurrentLang } from "@i18n/translation";
import { normalizePermissionLang } from "@i18n/permission";

const labels = {
  zh_CN: [
    "登录设备",
    "当前设备",
    "退出",
    "新设备类型",
    "最近 7 天 · 仅记录升级后的登录",
    "二次验证",
    "当前密码",
    "验证器动态码或备用码",
    "绑定验证器",
    "确认启用",
    "关闭二次验证",
    "保存以下单次备用码后重新登录。",
    "添加或替换通行密钥",
    "请输入验证器中的 6 位数字，或使用一次性备用码。",
    "使用通行密钥",
    "验证",
    "取消",
    "退出这个设备？",
    "在验证器中手动添加 Shirine，输入下方密钥。启用后所有设备须重新登录。",
    "完成，重新登录",
    "验证失败，请重试",
    "此会话已结束",
    "关闭二次验证并退出全部设备？",
  ],
  zh_TW: [
    "登入裝置",
    "目前裝置",
    "登出",
    "新裝置類型",
    "最近 7 天 · 僅記錄升級後的登入",
    "兩步驟驗證",
    "目前密碼",
    "驗證器動態碼或備用碼",
    "綁定驗證器",
    "確認啟用",
    "關閉兩步驟驗證",
    "儲存以下單次備用碼後重新登入。",
    "新增或替換通行密鑰",
    "請輸入驗證器中的 6 位數字，或使用一次性備用碼。",
    "使用通行密鑰",
    "驗證",
    "取消",
    "登出這個裝置？",
    "在驗證器中手動新增 Shirine，輸入下方密鑰。啟用後所有裝置須重新登入。",
    "完成，重新登入",
    "驗證失敗，請重試",
    "此工作階段已結束",
    "關閉兩步驟驗證並登出所有裝置？",
  ],
  en: [
    "Signed-in devices",
    "This device",
    "Sign out",
    "New device type",
    "Last 7 days · New sign-ins since the upgrade",
    "Two-step verification",
    "Current password",
    "Authenticator or recovery code",
    "Set up authenticator",
    "Enable",
    "Turn off verification",
    "Save these single-use codes before signing in again.",
    "Add or replace passkey",
    "Enter the six digits from your authenticator or a one-time recovery code.",
    "Use passkey",
    "Verify",
    "Cancel",
    "Sign out this device?",
    "Add Shirine to your authenticator with this key. Enabling will sign out all devices.",
    "Done, sign in again",
    "Verification failed. Try again.",
    "Session ended",
    "Turn off verification and sign out all devices?",
  ],
  ja: [
    "ログイン端末",
    "この端末",
    "ログアウト",
    "新しい端末の種類",
    "直近7日間の更新後のログイン",
    "2段階認証",
    "現在のパスワード",
    "認証コードまたは予備コード",
    "認証アプリを登録",
    "有効にする",
    "2段階認証を解除",
    "予備コードを保存して再ログインしてください。",
    "パスキーを追加・変更",
    "認証アプリの6桁または予備コードを入力してください。",
    "パスキーを使う",
    "確認",
    "キャンセル",
    "この端末をログアウトしますか？",
    "認証アプリにこの鍵で Shirine を追加してください。有効にすると全端末がログアウトします。",
    "再ログイン",
    "認証に失敗しました",
    "終了したセッション",
    "2段階認証を解除して全端末をログアウトしますか？",
  ],
};
export const factorText = () => labels[normalizePermissionLang(getCurrentLang())];
export async function finishSignIn(challenge: { id: string; options: any }) {
  const t = factorText();
  const proof = await new Promise<Record<string, unknown> | null>((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.style.cssText =
      "margin:auto;border-radius:1.5rem;padding:1.6rem;background:var(--surface-container);color:var(--on-surface);width:min(24rem,92vw);box-shadow:0 12px 60px #0003";
    const form = document.createElement("form");
    form.style.cssText = "display:grid;gap:1rem";
    const title = document.createElement("h2");
    title.textContent = t[5];
    title.style.fontWeight = "700";
    const text = document.createElement("p");
    text.textContent = t[13];
    const entry = document.createElement("input");
    entry.autocomplete = "one-time-code";
    entry.autocapitalize = "off";
    entry.placeholder = t[7];
    entry.required = true;
    entry.maxLength = 20;
    entry.pattern = "[A-Za-z0-9_\\-]{20}|[0-9]{6}";
    entry.style.cssText = "background:var(--surface);padding:.75rem;border-radius:.8rem;width:100%";
    form.append(title, text, entry);
    function button(i: number, run?: () => void) {
      const b = document.createElement("button");
      b.type = run ? "button" : "submit";
      b.textContent = t[i];
      b.style.cssText =
        "min-height:44px;border-radius:2rem;background:var(--primary-container);color:var(--on-primary-container);cursor:pointer";
      if (run) b.onclick = run;
      form.append(b);
    }
    function done(value: Record<string, unknown> | null) {
      dialog.close();
      dialog.remove();
      resolve(value);
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      done({ code: entry.value.trim() });
    };
    button(15);
    if (challenge.options && window.isSecureContext && window.PublicKeyCredential)
      button(14, async () => {
        try {
          const { startAuthentication } = await import("@simplewebauthn/browser");
          done({ response: await startAuthentication({ optionsJSON: challenge.options }) });
        } catch {
          text.textContent = t[20];
          entry.focus();
        }
      });
    button(16, () => done(null));
    dialog.oncancel = () => done(null);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    entry.focus();
  });
  if (!proof) return { success: false, error: t[16] };
  const result = await request("/auth/factors/complete", {
    method: "POST",
    body: JSON.stringify({ id: challenge.id, ...proof }),
  });
  return result.success ? request("/auth/me", { cache: "no-store" }) : result;
}

export const securityText=()=>({
  zh_CN:["","新设备类型","10 分钟内多次登录","新登录方式","确认是本人","有待核对的登录记录，如非本人请退出对应设备。"],
  zh_TW:["","新裝置類型","10 分鐘內多次登入","新登入方式","確認是本人","有待核對的登入記錄，若不是本人請登出對應裝置。"],
  en:["","New device type","Repeated sign-ins in 10 minutes","New sign-in method","This was me","Review recent sign-ins and sign out unfamiliar devices."],
  ja:["","新しいデバイス","10 分以内に複数回ログイン","新しいログイン方法","本人です","最近のログインを確認し、不明な端末をログアウトしてください。"]
})[normalizePermissionLang(getCurrentLang())];
