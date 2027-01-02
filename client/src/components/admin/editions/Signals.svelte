<script lang="ts">
  import {onMount} from "svelte";
  import {editionClient,type EditionProps} from "./edition-api";
  import {normalizePermissionLang} from "@i18n/permission";
  let {lang,message}:Pick<EditionProps,"lang"|"message">=$props();
  const {request}=editionClient();
  const text=$derived({
    zh_CN:["运行监控","匿名页面、图片与看板娘耗时","搜索词和无结果次数","站内媒体请求与传输量","单个来源每分钟的媒体请求上限，0 关闭，20 至 6000 开启","看板娘加载策略","原模型","自适应，9.5 秒未就绪时切换轻量模型","节省流量，始终使用站内轻量模型","前台维护模式，保留后台入口","保存设置","确认暂停前台页面访问？","最近 7 天","样本","均值 / 最大值","搜索无结果","手机","电脑","页面","首字节","最慢图片","看板娘就绪","限流","已保存","关闭统计将清除对应报表。启用前请更新隐私说明。搜索词会过滤常见敏感格式。","计时单位为毫秒，媒体按文件编号展示响应字节数。"],
    zh_TW:["執行監控","匿名頁面、圖片與看板娘耗時","搜尋字詞和無結果次數","媒體請求與流量","每來源每分鐘媒體請求上限，0 關閉，20 至 6000 開啟","看板娘載入策略","原模型","自動，9.5 秒切換輕量模型","固定輕量模型","前台維護模式，保留後台","儲存設定","暫停前台存取？","最近 7 天","樣本","平均 / 最大","無搜尋結果","手機","電腦","頁面","首位元組","最慢圖片","看板娘就緒","限流","已儲存","關閉統計會清除相應報表。啟用前請更新隱私說明。搜尋會過濾常見敏感格式。","單位為毫秒，媒體按文件編號顯示回應位元組數。"],
    en:["Site health","Anonymous page, image and mascot timing","Search terms and empty results","Media requests and traffic","Media requests per source per minute, 0 off or 20–6000","Mascot loading","Original","Switch to light model after 9.5 s","Always use the local light model","Maintenance page, keep admin available","Save settings","Suspend public pages?","Last 7 days","Samples","Average / maximum","Empty searches","Phone","Desktop","Page","First byte","Slowest image","Mascot ready","Throttled","Saved","Disabling a report deletes its data. Update your privacy notice first. Common sensitive formats are filtered.","Times in milliseconds. Media shows response bytes per file ID."],
    ja:["運用状況","匿名のページと画像、モデルの読み込み時間","検索語と該当なしの回数","メディアの通信量","1分間の上限、0で無効、20～6000","モデル読み込み","元のモデル","9.5秒後に軽量モデル","軽量モデルを使用","メンテナンス画面、管理画面は維持","設定を保存","公開ページを停止しますか？","直近7日間","件数","平均 / 最大","該当なし","スマホ","PC","ページ","最初のバイト","最長画像","モデル準備","制限","保存済み","無効にすると該当のデータを削除します。プライバシー通知を更新してください。","単位はミリ秒、メディアはファイル別のバイト数。"]
  }[normalizePermissionLang(lang)]);
  type Config={performance:boolean;traffic:boolean;search:boolean;limit:number;model:string;maintenance:boolean};
  type Stat={metric:string;segment:string;count:number;total:number;peak:number};
  let options=$state<Config>(),previous=$state.raw<Config>(),rows=$state<Stat[]>([]),saving=$state(false);
  const explanations:Record<string,string>={"400":"请求无效","401":"需要登录","403":"权限不足或签名失效","404":"资源不存在或不可见","416":"播放范围无效","429":"访问频率过高","500":"读取失败","502":"上游存储异常","503":"存储或权限服务不可用"};
  const names:Record<string,number>={page:18,ttfb:19,image:20,mascot:21,denied:22,dns:26};
  export const changed=()=>JSON.stringify(options)!==JSON.stringify(previous);
  export const busy=()=>saving;
  async function load(){
    const r=await request<Stat[]>("/signals/control");
    if(!r.success)return message(r.error||"×",true);
    options={...r.config};previous=r.config;rows=r.data||[];
  }
  onMount(()=>{void load()});
  async function save(){
    if(!options||saving||options.maintenance&&!previous?.maintenance&&!confirm(text[11]))return;
    saving=true;
    const r=await request("/signals/control",{method:"PUT",body:JSON.stringify({config:options,previous})});
    if(r.success){message(text[23]);await load()}else message(r.error||"×",true);
    saving=false;
  }
</script>
{#if options}
  <section class="stack panel">
    <h2>{text[0]}</h2>
    <fieldset class="stack" disabled={saving}>
      <label><input type="checkbox" bind:checked={options.performance}/>{text[1]}</label>
      <label><input type="checkbox" bind:checked={options.search}/>{text[2]}</label>
      <label><input type="checkbox" bind:checked={options.traffic}/>{text[3]}</label>
      <small>{text[24]}</small>
      <label>{text[4]}<input type="number" min="0" max="6000" bind:value={options.limit}/></label>
      <label>{text[5]}<select bind:value={options.model}><option value="normal">{text[6]}</option><option value="auto">{text[7]}</option><option value="light">{text[8]}</option></select></label>
      <label><input type="checkbox" bind:checked={options.maintenance}/>{text[9]}</label>
      <div><button class="primary m3-state-layer" disabled={!changed()||!Number.isInteger(options.limit)||options.limit!==0&&(options.limit<20||options.limit>6000)} onclick={save}>{text[10]}</button></div>
    </fieldset>
    <h3>{text[12]}</h3><small>{text[25]}</small>
    {#each rows as row}
      <div class="measure"><b>{row.metric==="query"?text[15]:row.metric==="media"?"Media":row.metric==="denied"?"HTTP":text[names[row.metric]]||"DNS"} · {row.segment==="mobile"?text[16]:row.segment==="desktop"?text[17]:row.segment}</b>
        <small>{text[13]} {row.count}</small><span>{row.metric==="denied"?(explanations[row.segment]||"请求失败")+(row.count>=20?" · 建议复查":""):row.metric==="media"?(row.total/1048576).toFixed(2)+" MiB":row.metric==="query"?String(row.total):text[14]+" "+Math.round(row.total/row.count)+" / "+row.peak}</span></div>
    {/each}
  </section>
{/if}
<style>
  fieldset{border:0;min-width:0}
  .measure{display:flex;flex-wrap:wrap;gap:1rem;border-top:1px solid var(--outline-variant);padding:.65rem 0;align-items:center}
  b{flex:1 1 10rem}
</style>