<script lang="ts">
  import Signals from "./Signals.svelte";
  let signals=$state<Signals>();
  import { onMount } from "svelte";
  import { normalizePermissionLang } from "@i18n/permission";
  import { preflightText } from "@i18n/preflight";
  import { editionClient,dateLabel,type EditionProps,type ShelfKind } from "./edition-api";
  import type { IssueCode } from "../../../../../shared/publication-check";
  type Item={kind:ShelfKind;id:number;title:string;draft:number;updated_at:number;issues:string|null;checked:number;jobs:string};
  type Job=Item&{state:string;action:string;due:number};
  let {manager,lang,message,edit}:EditionProps=$props();
  const {edition,request}=editionClient();
  const reportLabels=$derived({zh_CN:["读者纠错","处理完成"],zh_TW:["讀者糾錯","已處理"],en:["Corrections","Resolve"],ja:["訂正依頼","対応済み"]}[normalizePermissionLang(lang)]);
  type Report={id:number;post:number;title:string;excerpt:string;note:string;created:number};
  const adopt=$derived({zh_CN:["采纳并替换原文","将把选中原文替换为下列纯文字并保留修订，确认继续？"],zh_TW:["採納並替換原文","將以以下文字替換原文並保留修訂，確定嗎？"],en:["Apply correction","Replace the excerpt with this text and keep a revision?"],ja:["訂正を反映","履歴を残し、以下の文に置換しますか？"]}[normalizePermissionLang(lang)]);
  let reports=$state<Report[]>([]);
  async function applySuggestion(r:Report) {
    const path="/reader-tools/reports/"+r.id;
    const token=await request<string>(path+"/version");
    if(!token.success)throw Error(token.error||labels.checkingFailed);
    if(!confirm(adopt[1]+"\n\n− "+r.excerpt+"\n+ "+r.note))return;
    const result=await request(path+"/adopt",{method:"PUT",body:JSON.stringify({version:token.data})});
    if(!result.success)throw Error(result.error||labels.checkingFailed);
    await getReports();message(reportLabels[1]);
  }
  async function getReports(){
    const r=await request<Report[]>("/reader-tools/reports");
    if(!r.success)throw Error(r.error||labels.checkingFailed);
    reports=r.data||[];
  }
  const text=$derived({
    zh_CN:["存量内容巡检","搜索标题或编号","检查本页","自动轮查，每 5 分钟一项","上一页","下一页","复查与下架","定时下架","到期提醒","保存","取消任务","预览身份","访客","已登录","已解锁","已验证密码","可见","不可见","照片","检查","未发现问题","编辑","返回","未检查","变更后请重新安排","已完成","待复查","已排期","未发布","逐项核对","文章","动态","相册","独立页","没有匹配的内容","权限核对仅显示文字节选和照片数，不会扣除积分。"],
    zh_TW:["內容巡檢","搜尋標題或編號","檢查本頁","每 5 分鐘自動檢查一項","上一頁","下一頁","複查與下架","定時下架","到期提醒","儲存","取消任務","預覽身分","訪客","已登入","已解鎖","已驗證密碼","可見","不可見","照片","檢查","未發現問題","編輯","返回","未檢查","變更後請重新安排","已完成","待複查","已排程","未發佈","逐項核對","文章","動態","相簿","獨立頁","沒有符合的內容","權限核對僅顯示文字節錄和照片數，不扣除積分。"],
    en:["Content audit","Search titles or IDs","Check page","Check one item every 5 minutes","Previous","Next","Reviews and takedowns","Unpublish","Review reminder","Save","Cancel job","Preview as","Visitor","Signed in","Purchased","Password verified","Visible","Locked","Photos","Check","No issues found","Edit","Back","Unchecked","Changed, reschedule","Done","Review due","Scheduled","Draft","Review","Post","Moment","Album","Page","No results","Text excerpts and photo counts only. No points will be spent."],
    ja:["コンテンツ点検","タイトルまたは番号","このページを確認","5分ごとに1件確認","前へ","次へ","見直しと公開終了","公開終了","見直し通知","保存","取り消す","権限プレビュー","ゲスト","ログイン済み","購入済み","パスワード確認済み","閲覧可","非公開","写真","確認","問題なし","編集","戻る","未確認","変更あり、要再設定","完了","要確認","予約済み","下書き","詳細","記事","近況","アルバム","ページ","該当なし","抜粋と写真数のみ。ポイント消費なし。"]
  }[normalizePermissionLang(lang)]);
  const labels=$derived(preflightText(lang));
  let problems=$state(false),progress=$state(""),stop=$state(false);
  let rows=$state<Item[]>([]),jobs=$state<Job[]>([]),search=$state(""),offset=$state(0),more=$state(false),auto=$state(false);
  let selected=$state<Item|null>(null),viewer=$state("guest"),verified=$state(false),due=$state(""),action=$state("review");
  let mobile=$state(false),expanded=$state(false);
  let running=$state(false),result=$state<{visible:boolean;reason:string;text:string;photos:number}|null>(null);
  const kinds={post:30,moment:31,album:32,page:33},states:Record<string,number>={due:26,changed:24,scheduled:27,done:25};
  let repair=$state<{name:string;key:string;bucket:string}>(),replacing=$state(false);
  async function resolve(i:Item,label:string){
    const key=await save(route(i),{action:"repair",label}) as string;
    repair={name:label,key,bucket:key.startsWith("_storage/")?key.split("/")[1]:"r2"};
  }
  export const busy=()=>running||replacing||!!signals?.busy();
  export const changed=()=>!!signals?.changed();
  const route=(i:Item)=>"desk/item/"+i.kind+"/"+i.id;
  async function load(start=offset){
    const [data,list]=await Promise.all([edition<Item[]>("desk/items?q="+encodeURIComponent(search)+"&offset="+start+"&issues="+Number(problems)),edition<Job[]>("desk/jobs")]);
    if(!data.success||!list.success)throw Error(data.error||list.error);
    rows=data.data||[];jobs=list.data||[];auto=data.enabled;more=data.more;offset=start;
    window.dispatchEvent(new Event("shirine:due"));
  }
  async function run(work:()=>Promise<void>){
    if(running)return;
    running=true;
    try{await work()}catch(e){message(e instanceof Error?e.message:labels.checkingFailed,true)}finally{running=false}
  }
  async function save(path:string,body:unknown){
    const res=await edition<any>(path,body);
    if(!res.success)throw Error(res.error||labels.checkingFailed);
    return res.data;
  }
  function scan(items:Item[]){
    return run(async()=>{
      stop=false;
      try{for(const [index,i] of items.entries()){
        progress=(index+1)+" / "+items.length+" · "+i.title;
        do{
          const r=await edition<string[]>(route(i),{action:"scan"});
          if(!r.success)throw Error(r.error||labels.checkingFailed);
          if(!r.more){i.issues=r.details||JSON.stringify(r.data);i.checked=Date.now()/1000;break}
          progress=(index+1)+" / "+items.length+" · "+i.title+" · "+r.scanned+" "+text[18];
        }while(!stop);
        if(stop)break;
      }}finally{progress=""}
    });
  }
  function view(i:Item){selected=i;result=null;viewer="guest";verified=false;due="";action="review";}
  onMount(()=>{void run(async()=>{await Promise.all([load(),getReports()])})});
</script>
<div class="stack">
  {#if reports.length}
    <details class="panel">
      <summary>{reportLabels[0]} · {reports.length}</summary>
      {#each reports as r}
        <section><strong>{r.title}</strong> · {dateLabel(r.created)}
          <blockquote>{r.excerpt}</blockquote><p>{r.note}</p>
          <div class="row">
            {#if manager}<button class="primary" disabled={running} onclick={()=>run(()=>applySuggestion(r))}>{adopt[0]}</button>{/if}
            <button onclick={()=>edit("post",r.post)}>{text[21]}</button>
            <button disabled={running} onclick={()=>run(async()=>{
              const res=await request("/reader-tools/reports/"+r.id,{method:"PUT",body:"{}"});
              if(!res.success)throw Error(res.error||labels.checkingFailed);
              await getReports();
            })}>{reportLabels[1]}</button>
          </div>
        </section>
      {/each}
    </details>
  {/if}
  <div class="panel stack">
    {#if jobs.some(j=>j.state==="due")}
      <a href="#desk-reminders" class="pill" onclick={e=>{e.preventDefault();document.getElementById("desk-reminders")?.scrollIntoView({block:"start"})}}>{text[26]} · {jobs.filter(j=>j.state==="due").length} ↓</a>
    {/if}
    <div class="row"><h2>{text[0]}</h2>{#if running}<progress aria-label={labels.busy}></progress>{/if}</div>
    <form class="row" onsubmit={e=>{e.preventDefault();void run(()=>load(0))}}>
      <div class="fill"><input type="search" placeholder={text[1]} aria-label={text[1]} bind:value={search}/></div>
      <button class="primary m3-state-layer" disabled={running}>{text[1]}</button>
      <button type="button" class="m3-state-layer" disabled={running||!rows.length} onclick={()=>scan(rows)}>{text[2]}</button>
    </form>
    <div class="row"><label><input type="checkbox" disabled={running} bind:checked={problems} onchange={e=>{problems=e.currentTarget.checked;void run(()=>load(0))}}/>仅看有问题的内容</label>
      {#if progress}<span role="status">{progress}</span><button disabled={stop} onclick={()=>stop=true}>暂停巡检</button>{/if}</div>
    {#if manager}<label><input type="checkbox" checked={auto} disabled={running} onchange={()=>run(async()=>{await save("desk/auto",{enabled:!auto});auto=!auto})}/>{text[3]}</label>{/if}
    {#each rows as item (item.kind+item.id)}
      <section>
        <div class="row">
          <span class="pill">{text[kinds[item.kind]]} · {item.id}</span>
          <strong class="fill">{item.title||"#"+item.id}</strong>
          {#if item.draft}<small>{text[28]}</small>{/if}
          <button class="m3-state-layer" disabled={running} onclick={()=>scan([item])}>{text[19]}</button>
          <button class="m3-state-layer" disabled={running} onclick={()=>selected===item?selected=null:view(item)}>{selected===item?text[22]:text[29]}</button>
          <button disabled={running} onclick={()=>edit(item.kind,item.id)}>{text[21]}</button>
        </div>
        {#if !item.issues||item.checked<item.updated_at}<small>{text[23]}</small>
        {:else}<small>{dateLabel(item.checked)} · {item.issues==="[]"?text[20]:""}</small>
          {#each JSON.parse(item.issues) as issue}
            <div class="row">
              <small>{labels[(issue.code||issue) as IssueCode]} {issue.target||""}</small>
              {#if manager&&/\.(?:webp|jpe?g|png|avif|gif|svg|ico)$/i.test(issue.target||"")&&["mixed","exposed","notFound","unavailable"].includes(issue.code)}
                <button disabled={running||replacing} onclick={()=>run(()=>resolve(item,issue.target))}>核对并替换引用</button>
              {/if}
            </div>
          {/each}
        {/if}
        {#if selected===item}
          <div class="group stack">
            {#if item.kind==="post"||item.kind==="album"}
              <div class="row">
                <div class="fill"><select aria-label={text[11]} bind:value={viewer} onchange={()=>result=null}>
                  <option value="guest">{text[12]}</option><option value="member">{text[13]}</option><option value="paid">{text[14]}</option>
                </select></div>
                <label><input type="checkbox" bind:checked={verified} onchange={()=>result=null}/>{text[15]}</label>
                <button class="primary" disabled={running} onclick={()=>run(async()=>{result=await save(route(item),{action:"preview",viewer,verified})})}>{text[11]}</button>
              </div>
              <small>只读预览使用前台页面模板，不扣积分，也不改变登录状态。</small>
              {#if result}<strong>{result.visible?text[16]:text[17]} {result.visible&&item.kind==="album"?text[18]+" "+result.photos:""}</strong>
                {#if result.reason!=="draft"}
                  <div class="row">
                    <button aria-pressed={!mobile} onclick={()=>mobile=false}>桌面</button>
                    <button aria-pressed={mobile} onclick={()=>mobile=true}>手机</button>
                    <button onclick={()=>expanded=!expanded}>{expanded?"退出大图":"放大预览"}</button>
                  </div>
                  <div class="frame" class:expanded>
                    {#if expanded}<button class="primary" onclick={()=>expanded=false}>关闭预览</button>{/if}
                    <iframe title={text[11]} sandbox="allow-same-origin" referrerpolicy="no-referrer" class:mobile
                      src={"/admin/reader-preview/?kind="+item.kind+"&id="+item.id+"&view="+viewer+"&verified="+Number(verified)}
                      onload={e=>{const doc=(e.currentTarget as HTMLIFrameElement).contentDocument;if(doc)doc.addEventListener("click",ev=>ev.preventDefault(),true)}}></iframe>
                  </div>
                {:else}<small>{text[28]}</small>{/if}
              {/if}
            {/if}
            <div class="row">
              <div class="fill"><select aria-label={text[6]} bind:value={action}><option value="review">{text[8]}</option>{#if !item.draft}<option value="hide">{text[7]}</option>{/if}</select></div>
              <input type="datetime-local" aria-label={text[6]} bind:value={due} />
              <button class="primary" disabled={running||!due} onclick={()=>run(async()=>{
                if(action==="hide"&&!confirm(text[7]+" · "+item.title+" · "+due))return;
                await save(route(item),{action,due:Math.floor(Date.parse(due)/1000),version:item.updated_at});selected=null;await load();
              })}>{text[9]}</button>
            </div>
          </div>
        {/if}
      </section>
    {:else}{#if !running}<p>{text[34]}</p>{/if}{/each}
    <div class="row"><button disabled={running||!offset} onclick={()=>run(()=>load(offset-20))}>{text[4]}</button>
      <span>{offset/20+1}</span><button disabled={running||!more} onclick={()=>run(()=>load(offset+20))}>{text[5]}</button></div>
  </div>
  {#if jobs.length}
    <div class="panel stack" id="desk-reminders"><h2>{text[6]}</h2>
      {#each jobs as j}
        <div class="row"><span class="pill">{text[states[j.state]]}</span><b class="fill">{j.title}</b><span>{j.action==="hide"?text[7]:text[8]} · {dateLabel(j.due)}</span>
          <button disabled={running} onclick={()=>run(async()=>{if(confirm(text[10]+" · "+j.title+"?")){await save(route(j),{action:j.action,due:null});await load()}})}>{text[10]}</button>
        </div>
      {/each}
    </div>
  {/if}
  {#if manager&&repair}
    {#await import("../MediaReplacement.svelte")}
      <progress aria-label={labels.busy}></progress>
    {:then {default: Replace}}
      <Replace {lang} name={repair.name} original={repair.key} storage={repair.bucket} src=""
        bind:busy={replacing} onclose={()=>repair=undefined} refresh={()=>{for(const i of rows)i.checked=0;message("图片已更新，请重新巡检涉及的内容")}}/>
    {:catch}<button onclick={()=>repair=undefined}>{labels.checkingFailed}</button>{/await}
  {/if}
  {#if manager}<Signals {lang} {message} bind:this={signals}/>{/if}
</div>
<style>
  .row{display:flex;align-items:center;gap:.55rem;flex-wrap:wrap}
  section{border-block-start:1px solid var(--outline-variant);padding-block:.65rem}
  .group{margin-top:.65rem;background:var(--surface-container-low);padding:1rem;border-radius:1.1rem}
  .frame{display:grid;gap:.65rem;justify-items:center;min-width:0;position:relative}
  .frame.expanded{position:fixed;inset:0;z-index:9999;padding:1rem;grid-template-rows:auto 1fr;background:var(--surface)}
  .frame iframe{height:65dvh;width:100%;background:white;border:0;border-radius:1rem}
  .expanded iframe{height:100%}
  .frame iframe.mobile{max-width:390px}
  progress{width:5.5rem;height:.3rem;accent-color:var(--primary)}
</style>