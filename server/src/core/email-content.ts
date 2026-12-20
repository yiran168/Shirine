/** Text-only service mail. Never include private user content or bearer links. */
export type EmailContent = string | { subject: string; text: string; code?: string };

export function emailContent(value: EmailContent) {
  if (typeof value !== "string") return value;
  return accountCode("register", value);
}

export function accountCode(purpose: "register" | "verify" | "reset", code: string) {
  const action = { register: "注册", verify: "验证邮箱", reset: "重置密码" }[purpose];
  return {
    code,
    subject: `Shirine ${action}验证码`,
    text: `你的 Shirine ${action}验证码是 ${code}，5 分钟内有效。请勿将验证码告知他人。如非本人操作，请忽略此邮件。`,
  };
}
