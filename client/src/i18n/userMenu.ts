/**
 * User Menu & Avatar i18n dictionary
 * Strictly following specification:
 * 简体中文: 登录 | 注册账号 | 每日签到 | 今日已签到 | 更换头像 | 退出登录 | 管理后台
 * 繁體中文: 登入 | 註冊帳號 | 每日簽到 | 今日已簽到 | 更換頭像 | 退出登入 | 管理後台
 * English: Sign in | Sign up | Daily check-in | Checked in today | Change avatar | Sign out | Admin panel
 * 日本語: ログイン | 新規登録 | 毎日チェックイン | チェックイン済み | アバター変更 | ログアウト | 管理画面
 */

export const userMenuI18n = {
  zh_CN: {
    signIn: "登录",
    signUp: "注册账号",
    dailyCheckin: "每日签到",
    checkedInToday: "今日已签到",
    changeAvatar: "更换头像",
    signOut: "退出登录",
    adminPanel: "管理后台",
    checkinSuccess: "签到成功！获得 +{points} 积分",
    selectAvatar: "更换二次元头像",
    currentAvatar: "当前头像",
    cancel: "取消",
    confirm: "完成",
    avatarHint: "任选一张头像，点击即保存。",
    avatarSaving: "正在保存…",
    avatarError: "头像保存失败，请重试",
    close: "关闭",
  },
  zh_TW: {
    signIn: "登入",
    signUp: "註冊帳號",
    dailyCheckin: "每日簽到",
    checkedInToday: "今日已簽到",
    changeAvatar: "更換頭像",
    signOut: "退出登入",
    adminPanel: "管理後台",
    checkinSuccess: "簽到成功！獲得 +{points} 積分",
    selectAvatar: "更換二次元頭像",
    currentAvatar: "當前頭像",
    cancel: "取消",
    confirm: "完成",
    avatarHint: "任選一張頭像，點擊即儲存。",
    avatarSaving: "正在儲存…",
    avatarError: "頭像儲存失敗，請重試",
    close: "關閉",
  },
  en: {
    signIn: "Sign in",
    signUp: "Sign up",
    dailyCheckin: "Daily check-in",
    checkedInToday: "Checked in today",
    changeAvatar: "Change avatar",
    signOut: "Sign out",
    adminPanel: "Admin panel",
    checkinSuccess: "Checked in! Earned +{points} points",
    selectAvatar: "Change Anime Avatar",
    currentAvatar: "Current Avatar",
    cancel: "Cancel",
    confirm: "Done",
    avatarHint: "Choose an avatar to save it instantly.",
    avatarSaving: "Saving…",
    avatarError: "Couldn't save the avatar. Try again.",
    close: "Close",
  },
  ja: {
    signIn: "ログイン",
    signUp: "新規登録",
    dailyCheckin: "毎日チェックイン",
    checkedInToday: "チェックイン済み",
    changeAvatar: "アバター変更",
    signOut: "ログアウト",
    adminPanel: "管理画面",
    checkinSuccess: "チェックイン完了！+{points} ポイント獲得",
    selectAvatar: "アバター変更",
    currentAvatar: "現在のアバター",
    cancel: "キャンセル",
    confirm: "完了",
    avatarHint: "アバターを選択するとすぐに保存されます。",
    avatarSaving: "保存中…",
    avatarError: "保存できませんでした。もう一度お試しください。",
    close: "閉じる",
  },
} as const;

export type UserMenuLang = keyof typeof userMenuI18n;

export function getUserMenuText(lang: string = "zh_CN") {
  const normalized = lang.replace("-", "_") as UserMenuLang;
  return userMenuI18n[normalized] || userMenuI18n.zh_CN;
}
