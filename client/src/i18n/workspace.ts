import { normalizePermissionLang } from "./permission";

const labels = {
  zh_CN: {
    listConflict: "其他窗口已保存新版本。本次修改仍在这里，请先复制需要保留的内容，再加载新版。",
    listReload: "加载新版", listFailed: "保存失败，修改已保留，请重试。", listSaved: "列表已保存",
    listLarge: "列表内容过大，请精简后重试。", listSaving: "正在保存…", listAdd: "新增条目",
    listPreset: "恢复默认预设", listEmpty: "暂无条目", listDrag: "按住拖拽排序", listSite: "添加站点",
    ai: "AI 工作台", user: "普通用户", read: "只读", edit: "编辑", manage: "管理", owner: "站长", access: "后台权限",
    hint: "只读可查看草稿、受限内容、评论和媒体。编辑另可发布内容、上传和回复。管理可删除、审核和配置系统。只有站长能授予管理权限。",
    confirm: "更改后该账号需要重新登录。确认更改权限？", done: "后台权限已更新", failed: "权限更新失败，请刷新后重试",
    browse: "查看原文", view: "仅可浏览、预览和复制站内链接", restricted: "只读账号不能编辑内容",
    storage: "媒体库位置", author: "编辑者",
  },
  zh_TW: {
    listConflict: "其他視窗已儲存新版本。本次修改仍在這裡，請先複製要保留的內容，再載入新版。",
    listReload: "載入新版", listFailed: "儲存失敗，修改已保留，請重試。", listSaved: "清單已儲存",
    listLarge: "清單內容過大，請精簡後重試。", listSaving: "正在儲存…", listAdd: "新增項目",
    listPreset: "還原預設", listEmpty: "暫無項目", listDrag: "按住拖曳排序", listSite: "新增網站",
    ai: "AI 工作臺", user: "一般使用者", read: "唯讀", edit: "編輯", manage: "管理", owner: "站長", access: "後台權限",
    hint: "唯讀可檢視草稿、受限內容、留言與媒體。編輯另可發佈、上傳和回覆。管理可刪除、審核與設定系統。只有站長能授予管理權限。",
    confirm: "變更後該帳號需要重新登入。確認變更權限？", done: "後台權限已更新", failed: "更新權限失敗，請重新整理後重試",
    browse: "查看原文", view: "僅可瀏覽、預覽與複製站內連結", restricted: "唯讀帳號無法編輯內容",
    storage: "媒體庫位置", author: "編輯者",
  },
  en: {
    listConflict: "Another window saved a newer version. Your edits are still here. Copy what you need before loading the latest version.",
    listReload: "Load latest", listFailed: "Could not save. Your edits are still here. Try again.", listSaved: "List saved",
    listLarge: "The list is too large. Shorten it and try again.", listSaving: "Saving…", listAdd: "Add item",
    listPreset: "Restore defaults", listEmpty: "No items yet", listDrag: "Drag to reorder", listSite: "Add site",
    ai: "AI workbench", user: "Member", read: "Read only", edit: "Editor", manage: "Manager", owner: "Owner", access: "Workspace access",
    hint: "Readers can see drafts, restricted posts, comments and media. Editors can also publish, upload and reply. Managers can delete, moderate and change settings. Only the owner can appoint managers.",
    confirm: "The account will need to sign in again. Change access?", done: "Access updated", failed: "Could not update access. Refresh and try again.",
    browse: "View original", view: "Browse, preview and copy internal links", restricted: "This is a read-only account.",
    storage: "Media library", author: "Editor",
  },
  ja: {
    listConflict: "別の画面で新しい内容が保存されました。編集中の内容は残っています。必要な内容をコピーしてから最新版を読み込んでください。",
    listReload: "最新版を読み込む", listFailed: "保存できませんでした。編集内容を保持しています。もう一度お試しください。", listSaved: "一覧を保存しました",
    listLarge: "一覧の容量が大きすぎます。内容を減らしてください。", listSaving: "保存中…", listAdd: "項目を追加",
    listPreset: "初期設定に戻す", listEmpty: "まだ項目がありません", listDrag: "ドラッグして並べ替え", listSite: "サイトを追加",
    ai: "AI ワークベンチ", user: "一般ユーザー", read: "閲覧のみ", edit: "編集者", manage: "管理者", owner: "サイト所有者", access: "管理画面の権限",
    hint: "閲覧者は下書き・限定記事・コメント・メディアを確認できます。編集者は公開・アップロード・返信も可能です。管理者は削除・審査・設定ができます。管理者の任命は所有者のみです。",
    confirm: "変更すると再ログインが必要です。権限を変更しますか？", done: "権限を変更しました", failed: "権限を更新できません。再読み込みしてお試しください。",
    browse: "元の投稿を見る", view: "閲覧・プレビュー・サイト内リンクのコピーのみ", restricted: "閲覧専用アカウントでは編集できません",
    storage: "メディアライブラリ", author: "編集者",
  },
};

export function workspaceText(lang: string) {
  return labels[normalizePermissionLang(lang)];
}
