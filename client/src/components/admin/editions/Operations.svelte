<script lang="ts">
  import { onDestroy,onMount } from "svelte";
  import {editionClient,dateLabel,type EditionProps} from "./edition-api";
  let {message,edit}:EditionProps=$props();
  const {request}=editionClient();
  type Job={task:string;kind:string;id:number;time:number;state:string};
  type Move={source:string;destination:string;state:string;bytes:number;updated:number};
  type Link={id:number;name:string;url:string};
  type Channel={name:string;id:string;canUpload:boolean};
  type Report={day:string;payload:string;captured:number};
  type LibraryFile={key:string;size:number;originalName:string};
  type Data={jobs:Job[];moves:Move[];links:Link[];ready:boolean;usage:Report[];limits:Record<string,number>};
  const metrics:Record<string,string>={requests:"Worker 请求",errors:"Worker 错误",rowsRead:"D1 读取行数",rowsWritten:"D1 写入行数",objectCount:"R2 对象峰值",payloadSize:"R2 字节峰值"};
  const states:Record<string,string>={active:"已切换",ready:"已校验",copying:"复制中",removing:"清理中",failed:"失败",scheduled:"待执行",due:"待复查",changed:"需重新核对",done:"完成",running:"进行中",sent:"已通知",local:"已记录",verified:"演练通过",empty:"无内容"};
  const tasks:Record<string,string>={review:"复查",hide:"下架",publish:"发布",alert:"异常",report:"AI 报告",backup:"备份验证"};
  let overview=$state<Data>(),loading=$state(false),choices=$state<Channel[]>([]),limits=$state<Record<string,number>>({});
  let from=$state(""),to=$state(""),files=$state<LibraryFile[]>([]),picked=$state<string[]>([]),cursor=$state(""),progress=$state("");
  let statuses=$state<Record<number,string>>({}),checking=$state(false),baseline=$state("{}");
  const abort=new AbortController();
  export const busy=()=>loading;
  export const changed=()=>baseline!==JSON.stringify(limits);
  onDestroy(()=>abort.abort());
  async function call<T>(path:string,payload?:object){
    const r=await request<T>(path,{signal:abort.signal,...(payload?{method:"PUT",body:JSON.stringify(payload)}:{})});
    if(!r.success)throw Error(r.error||"请求失败");
    return r;
  }
  async function load(reset=false){
    const next=(await call<Data>("/admin/ops")).data;
    if(!next)return;
    overview=next;
    if(reset){limits={...next.limits};baseline=JSON.stringify(limits)}
  }
  async function run(action:()=>Promise<void>){
    if(loading)return;
    loading=true;
    try{await action()}catch(e){if(!abort.signal.aborted)message(e instanceof Error?e.message:"操作失败",true)}
    finally{loading=false;progress=""}
  }
  onMount(()=>{void run(async()=>{
    await load(true);
    const res=(await call<{channels:Channel[];r2Available:boolean}>("/storage")).data;
    if(res)choices=[...(res.r2Available?[{id:"r2",name:"R2",canUpload:true}]:[]),...res.channels];
    from=choices[0]?.id||"";
  })});
  async function catalog(next=""){
    if(!from)return;
    const r=await call("/upload?storage="+encodeURIComponent(from)+"&cursor="+encodeURIComponent(next));
    files=r.objects||[];cursor=r.cursor||"";picked=[];
  }
  function migrate(action:string,keys:string[]){
    if(!keys.length||!confirm(({copy:"复制到所选存储桶并校验，不切换访问",activate:"切换到已验证的副本",revert:"恢复访问原件",remove:"永久清理副本，保留原件"} as Record<string,string>)[action]+" · "+keys.length+" 项？"))return;
    void run(async()=>{
      try{
        let i=0;
        for(const source of keys){
          progress=(++i)+" / "+keys.length;
          await call("/admin/ops/move",{source,to,action});
          picked=picked.filter(k=>k!==source);
        }
        message("操作已完成");
      }finally{await load()}
    });
  }
  async function check(links:Link[]){
    if(checking)return;
    checking=true;
    try{
      for(const link of links){
        if(abort.signal.aborted)return;
        const id=link.id;
        statuses[id]="检查中…";
        try{
          const u=new URL(link.url);
          if(u.protocol!=="https:"||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost|lan|home|test)$/i.test(u.hostname)){
            statuses[id]="需手动检查";continue;
          }
          const r=await fetch(u.href,{method:"HEAD",cache:"no-store",mode:"no-cors",redirect:"manual",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.any([abort.signal,AbortSignal.timeout(4500)])});
          statuses[id]=r.type==="opaque"?"有响应 · 状态未知":r.type==="opaqueredirect"?"发生重定向":String(r.status);
        }catch{statuses[id]="超时或浏览器拦截"}
      }
    }finally{checking=false}
  }
</script>
<div class="stack">
  <div class="row">
    <h2 class="fill">系统任务</h2>
    {#if loading}<span>{progress}</span><progress aria-label="处理中"></progress>{/if}
    <button disabled={loading} onclick={()=>run(()=>load())}>刷新</button>
  </div>
  {#if overview}
    <details open class="panel">
      <summary>最近任务与异常 · {overview.jobs.length}</summary>
      <div class="scroll">
        {#each overview.jobs as j}
          <div class="row entry">
            <span class="pill">{states[j.state]||j.state}</span>
            <span class="fill">{tasks[j.task]||j.task} · {j.kind} {j.id?"#"+j.id:""}</span>
            <small>{dateLabel(j.time)}</small>
            {#if ["review","hide","publish"].includes(j.task)&&(j.kind==="post"||j.kind==="moment")}
              <button onclick={()=>edit(j.kind as "post"|"moment",j.id)}>编辑</button>
            {/if}
          </div>
        {:else}<p class="note">当前没有任务</p>{/each}
      </div>
    </details>
    <details class="panel">
      <summary>Cloudflare 用量和提醒</summary>
      <p class="note">按 UTC 日汇总，留空或 0 关闭单项提醒。每小时自动采集，达到阈值时沿用异常通知设置。R2 显示当日峰值。</p>
      {#if !overview.ready}<p>尚未绑定只读分析令牌和资源标识，请参阅部署文档。</p>{/if}
      <div class="grid">
        {#each Object.entries(metrics) as [k,name]}<label>{name}<input type="number" min="0" step="1" bind:value={limits[k]} placeholder="0"/></label>{/each}
      </div>
      <div class="row entry">
        <button class="primary" disabled={loading||!changed()} onclick={()=>run(async()=>{await call("/admin/ops/limits",limits);await load(true);message("已保存")})}>保存提醒值</button>
        <button disabled={loading||!overview.ready} onclick={()=>run(async()=>{await call("/admin/ops/metrics",{});await load()})}>立即读取</button>
      </div>
      {#each overview.usage as day}
        <section class="entry"><b>{day.day}</b> · {dateLabel(day.captured)}
          <div class="grid">{#each Object.entries(JSON.parse(day.payload)) as [k,n]}<span>{metrics[k]} · {Number(n).toLocaleString()}</span>{:else}<small>暂无统计</small>{/each}</div>
        </section>
      {/each}
    </details>
    <details class="panel">
      <summary>存储桶迁移 · {overview.moves.length}</summary>
      <p class="note">原件保留用于回退，公开链接和权限不变。复制会产生存储和流量费用。一次最多 10 项，每件最多 16 MiB。先校验副本，再手动切换。</p>
      <div class="row">
        <label>来源<select disabled={loading} bind:value={from} onchange={()=>{files=[];picked=[];cursor="";to=""}}>{#each choices as ch}<option value={ch.id}>{ch.name}</option>{/each}</select></label>
        <label>目标<select disabled={loading} bind:value={to}><option value="">选择目标</option>{#each choices.filter(c=>c.canUpload&&c.id!==from) as ch}<option value={ch.id}>{ch.name}</option>{/each}</select></label>
        <button disabled={loading||!from} onclick={()=>run(()=>catalog())}>读取文件</button>
        {#if cursor}<button disabled={loading} onclick={()=>run(()=>catalog(cursor))}>下一页</button>{/if}
      </div>
      {#if choices.length<2}<small>请先在系统设置添加另一个存储桶。</small>{/if}
      <div class="scroll">
        {#each files as f}
          <label class="row entry"><input type="checkbox" disabled={loading||f.size>16777216||(!picked.includes(f.key)&&picked.length>=10)||overview.moves.some(m=>m.source===f.key)} value={f.key} bind:group={picked}/><span>{f.originalName}</span><small>{(f.size/1048576).toFixed(2)} MiB</small></label>
        {/each}
      </div>
      {#if files.length}<button class="primary" disabled={loading||!picked.length||!to||from===to} onclick={()=>migrate("copy",[...picked])}>复制并校验 · {picked.length}</button>{/if}
      {#each overview.moves as r}
        <div class="row entry">
          <span class="fill">{r.source} → {r.destination.startsWith("_storage/")?r.destination.split("/")[1]:"R2"}</span><b>{states[r.state]}</b>
          {#if r.state==="active"}
            <button disabled={loading} onclick={()=>migrate("revert",[r.source])}>回退</button>
          {:else}
            {#if r.state==="ready"}<button disabled={loading} onclick={()=>migrate("activate",[r.source])}>切换</button>{/if}
            <button disabled={loading} onclick={()=>migrate("remove",[r.source])}>清理副本</button>
          {/if}
        </div>
      {/each}
    </details>
    <details class="panel">
      <summary>友链检查 · {overview.links.length}</summary>
      <p class="note">从当前浏览器访问已通过的 HTTPS 友链，不携带本站凭证。跨站限制可能隐藏状态码，结果仅供人工核对。</p>
      <button disabled={checking||!overview.links.length} onclick={()=>overview&&check(overview.links)}>检查全部</button>
      <div class="scroll">
        {#each overview.links as link}
          <div class="row entry"><span class="fill">{link.name}</span><small>{statuses[link.id]||"未检查"}</small>
            <button disabled={checking} onclick={()=>check([link])}>检查</button></div>
        {/each}
      </div>
    </details>
  {/if}
</div>
<style>
  .scroll{max-height:22rem;overflow:auto}
  .entry{padding-block:.55rem;border-bottom:1px solid var(--outline-variant)}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.75rem}
  progress{width:6rem;height:.32rem;accent-color:var(--primary)}
</style>
