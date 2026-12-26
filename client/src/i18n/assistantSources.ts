import { normalizePermissionLang } from "./permission";

const labels = {
  zh_CN: {
    heading: "参考资料",
    add: "添加资料",
    remove: "移除资料",
    title: "资料标题",
    excerpt: "可引用的摘录",
    link: "原文链接（可选）",
    privacy: "只把标题和摘录发送给当前 AI 服务。请使用有权分享的资料。原文链接留在本地，采用草稿后会出现在正文中。",
    badLink: "请使用公开的 HTTPS 链接，移除签名、凭据和临时访问参数。",
    invalid: "请填写标题和摘录，将链接移到原文链接栏，并移除私密段落或凭据。",
    check: "待核对",
    report: "引用资料 {used} 条，待核对 {checks} 处。请对照原文确认内容。",
    partial: "生成中断，引用尚未整理。请重新生成完整草稿。",
  },
  zh_TW: {
    heading: "參考資料",
    add: "新增資料",
    remove: "移除資料",
    title: "資料標題",
    excerpt: "可引用的摘錄",
    link: "原文連結（選填）",
    privacy: "只將標題和摘錄傳送至目前的 AI 服務。請使用有權分享的資料。原文連結留在本機，採用草稿後會顯示在內文。",
    badLink: "請使用公開的 HTTPS 連結，移除簽章、憑證與臨時存取參數。",
    invalid: "請填寫標題與摘錄，將連結移到原文連結欄，並移除私密段落或憑證。",
    check: "待核對",
    report: "引用資料 {used} 則，待核對 {checks} 處。請對照原文確認內容。",
    partial: "生成中斷，引用尚未整理。請重新產生完整草稿。",
  },
  en: {
    heading: "Sources",
    add: "Add source",
    remove: "Remove source",
    title: "Source title",
    excerpt: "Excerpt to cite",
    link: "Original URL (optional)",
    privacy: "Only titles and excerpts go to the AI provider. Use material you can share. Links stay in the editor and appear in the draft if cited.",
    badLink: "Use a public HTTPS link without signatures, credentials or temporary access parameters.",
    invalid: "Enter a title and excerpt. Put links in the URL field and remove credentials or private passages.",
    check: "Verify",
    report: "Draft uses {used} sources and flags {checks} passages. Check citations against the originals.",
    partial: "Generation stopped before citations were applied. Regenerate to complete the draft.",
  },
  ja: {
    heading: "参考資料",
    add: "資料を追加",
    remove: "資料を削除",
    title: "資料のタイトル",
    excerpt: "引用する抜粋",
    link: "原文のリンク（任意）",
    privacy: "タイトルと抜粋だけを AI サービスに送信します。共有できる資料を使用してください。リンクはエディターに残り、引用時に本文に追加されます。",
    badLink: "署名、認証情報、一時的なアクセスキーのない公開 HTTPS リンクを入力してください。",
    invalid: "タイトルと抜粋を入力し、リンクは専用欄に移動して、非公開部分と認証情報を削除してください。",
    check: "要確認",
    report: "資料 {used} 件を引用し、{checks} 箇所に確認が必要です。原文と照合してください。",
    partial: "生成が中断されました。引用を付けるには再生成してください。",
  },
} as const;

export function sourceText(lang: string) {
  return labels[normalizePermissionLang(lang)];
}
