import { normalizePermissionLang } from "./permission";

const labels = {
  zh_CN: {
    workspace: "内容运营",
    confirmTrash: "移入回收站？30 天内可恢复为草稿。",
    review: "审核评论",
    quick: "快捷管理",
  },
  zh_TW: {
    workspace: "內容營運",
    confirmTrash: "移至資源回收筒？30 天內可還原為草稿。",
    review: "審核留言",
    quick: "快速管理",
  },
  en: {
    workspace: "Publishing",
    confirmTrash: "Move to trash? You can restore it as a draft for 30 days.",
    review: "Review",
    quick: "Shortcuts",
  },
  ja: {
    workspace: "コンテンツ運営",
    confirmTrash: "ごみ箱へ移動しますか？30日以内なら下書きに戻せます。",
    review: "コメント確認",
    quick: "クイック管理",
  },
} as const;

export function editionEntryText(lang: string) {
  return labels[normalizePermissionLang(lang)];
}
