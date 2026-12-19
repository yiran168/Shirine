import { normalizePermissionLang } from "./permission";

const labels = {
  zh_CN: {
    title: "看板娘", guest: "前台显示", admin: "后台显示", lang: "默认台词语言", library: "模型库", add: "新增模型",
    selected: "待保存", current: "使用中", choose: "选用", local: "站内", remote: "外部",
    active: "选中的模型地址", modelName: "模型名称", address: "模型 JSON 地址", remove: "删除模型",
    help: "选中模型后可先预览。保存所有设定后，前台和后台将使用同一个模型。",
    addressHelp: "支持站内绝对路径和公开 HTTPS 链接。外站需允许跨域读取模型、贴图与动作文件。启用后，模型地址对访客可见。",
    dialogue: "自定义台词", quoteHelp: "每行一句，随机显示。留空时使用所选语言的默认台词。",
    preview: "预览所选模型", close: "关闭", retry: "重新加载", loading: "正在加载模型…", loaded: "模型已显示",
    failed: "无法显示模型，请检查 JSON 地址、配套文件和跨域权限。", slow: "仍在加载，可继续等待或重试。",
    path: "请填写可公开访问的 JSON 地址，使用 / 开头的站内路径或 HTTPS 链接，去掉密钥和临时签名。",
    duplicate: "模型地址重复，请保留一条。", name: "请填写模型名称。", missing: "请检查模型库中标出的项目。",
    confirm: "确定删除选中的模型并改用 NOIR 吗？保存后生效。", defaults: "补回预设", license: "示例模型使用条款",
    restore: "当前页面正在使用备用模型 NOIR。请检查所选模型或重试。",
  },
  zh_TW: {
    title: "看板娘", guest: "前台顯示", admin: "後台顯示", lang: "預設台詞語言", library: "模型庫", add: "新增模型",
    selected: "待儲存", current: "使用中", choose: "選用", local: "站內", remote: "外部",
    active: "選取的模型網址", modelName: "模型名稱", address: "模型 JSON 網址", remove: "刪除模型",
    help: "選取模型後可先預覽。儲存所有設定後，前台和後台將使用同一個模型。",
    addressHelp: "支援站內絕對路徑與公開 HTTPS 連結。外站需允許跨域讀取模型、貼圖與動作檔。啟用後，訪客可查看模型網址。",
    dialogue: "自訂台詞", quoteHelp: "每行一句，隨機顯示。留空時使用所選語言的預設台詞。",
    preview: "預覽所選模型", close: "關閉", retry: "重新載入", loading: "正在載入模型…", loaded: "已顯示模型",
    failed: "無法顯示模型，請檢查 JSON 網址、配套檔案和跨域權限。", slow: "仍在載入，可以繼續等待或重試。",
    path: "請填入公開的 JSON 網址，使用 / 開頭的站內路徑或 HTTPS 連結，移除金鑰和臨時簽章。",
    duplicate: "模型網址重複，請保留一筆。", name: "請填入模型名稱。", missing: "請檢查模型庫中標示的項目。",
    confirm: "確定要刪除選取的模型並改用 NOIR 嗎？儲存後生效。", defaults: "補回預設", license: "範例模型使用條款",
    restore: "目前頁面正在使用備用模型 NOIR。請檢查所選模型或重試。",
  },
  en: {
    title: "Mascot", guest: "Show on blog", admin: "Show in admin", lang: "Default dialogue language", library: "Models", add: "Add model",
    selected: "Unsaved", current: "Active", choose: "Select", local: "Local", remote: "External",
    active: "Selected model URL", modelName: "Model name", address: "Model JSON URL", remove: "Remove model",
    help: "Preview your choice before saving. Saving all settings applies the same model to the blog and admin panel.",
    addressHelp: "Use a site path or public HTTPS URL. External hosts must allow cross-origin access to the model, textures and motions. Visitors can see the active URL.",
    dialogue: "Custom dialogue", quoteHelp: "One line per phrase, chosen at random. Leave empty to use the default phrases in your chosen language.",
    preview: "Preview selected model", close: "Close", retry: "Retry", loading: "Loading model…", loaded: "Model displayed",
    failed: "Could not display this model. Check the JSON URL, related files and cross-origin permissions.", slow: "Still loading. You can wait or retry.",
    path: "Use a public JSON path starting with / or an HTTPS URL without credentials or temporary signatures.",
    duplicate: "Use each model URL only once.", name: "Enter a model name.", missing: "Check the highlighted models.",
    confirm: "Remove the selected model and use NOIR instead when you save?", defaults: "Restore presets", license: "Sample model terms",
    restore: "This page is using NOIR as a fallback. Check the model or try again.",
  },
  ja: {
    title: "看板娘", guest: "ブログに表示", admin: "管理画面に表示", lang: "標準のセリフの言語", library: "モデル一覧", add: "モデルを追加",
    selected: "未保存", current: "使用中", choose: "選択", local: "サイト内", remote: "外部",
    active: "選択したモデルの URL", modelName: "モデル名", address: "モデルの JSON URL", remove: "モデルを削除",
    help: "選択後にプレビューできます。設定を保存するとブログと管理画面に同じモデルが表示されます。",
    addressHelp: "サイト内の絶対パスまたは公開 HTTPS URL を指定してください。外部ホストではモデルやテクスチャ、モーションのクロスオリジン読み込みを許可してください。使用中の URL は訪問者にも見えます。",
    dialogue: "カスタムセリフ", quoteHelp: "1 行ずつ入力するとランダムに表示されます。空欄にすると選択した言語の標準のセリフを使います。",
    preview: "選んだモデルをプレビュー", close: "閉じる", retry: "再読み込み", loading: "読み込み中…", loaded: "モデルを表示しました",
    failed: "表示できません。JSON の URL、関連ファイル、クロスオリジンの設定を確認してください。", slow: "読み込み中です。待つか、再試行してください。",
    path: "/ から始まる公開 JSON のパスまたは HTTPS URL を使ってください。認証情報と一時署名は除いてください。",
    duplicate: "モデルの URL が重複しています。", name: "モデル名を入力してください。", missing: "モデル一覧の強調された項目を確認してください。",
    confirm: "選択中のモデルを削除し、保存後に NOIR を使用しますか？", defaults: "プリセットを復元", license: "サンプルモデルの利用条件",
    restore: "現在このページでは代わりに NOIR を表示しています。モデルを確認するか、もう一度お試しください。",
  },
} as const;

export function getMascotText(lang: string) {
  return labels[normalizePermissionLang(lang)];
}
