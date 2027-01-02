<script lang="ts">
  import {onMount} from "svelte";
  import {imageType} from "../../../../../shared/image-type";
  import {editionClient,dateLabel,type EditionProps} from "./edition-api";
  let {message,edit}:EditionProps=$props();
  const {request}=editionClient();
  const jobs={answers:"知识问答",style:"风格仿写",links:"内链建议",alt:"配图与替代文字",translate:"翻译",comments:"评论摘要",weekly:"周报",review:"内容复核"};
  const names={...jobs,writing:"写作助手",moderation:"管理决策"};
  const langs={zh_CN:"简体中文",zh_TW:"繁體中文",en:"English",ja:"日本語"};
  type Key=keyof typeof jobs;
  type Source={id:number;title:string;sample:string;slug:string};
  type RecordItem={id:number;task:Key;content:string;state:string;revision:number;sources:Source[];created:number;stale:boolean;language:keyof typeof langs};
  type Plan={models:Partial<Record<keyof typeof names,string>>;rate:number;budget:number;backup:string;weekly:string[]};
  type Dashboard={list:RecordItem[];plan:Plan;month:string;usage:{task:keyof typeof names;day:string;input:number|null;output:number|null;tokens:number|null;billed:number|null;measured:number;priced:number;model:string;calls:number;units:number;cost:number;failed:number}[];runs:{task:Key;created:number;status:string}[]};
  let query=$state(""),question=$state(""),task=$state<Key>("answers"),language=$state("zh_CN"),pending=$state(false);
  let selected=$state<number[]>([]),sources=$state<Source[]>([]),plan=$state<Plan>(),dashboard=$state<Dashboard>();
  let baseline=$state(""),originals=$state<Record<number,string>>({});
  let previews=$state<string[]>([]),consent=$state(false);
  let batch=$state("");
  async function prepare(files:File[]){
    consent=false;previews=[];
    if(files.length>6)throw Error("每批最多 6 张图片");
    const list:string[]=[];
    for(const file of files)list.push(await thumbnail(file));
    previews=list;
  }
  async function thumbnail(file:File){
    // Some file pickers leave File.type blank even for valid WebP files.
    const mime = imageType(await file.slice(0, 32).arrayBuffer());
    if (!mime || !["image/jpeg","image/webp","image/png"].includes(mime) || file.size > 12*1024*1024)
      throw Error("仅支持 12 MiB 以内的 JPEG、WebP 和 PNG");
    const image = await createImageBitmap(file.slice(0, file.size, mime));
    try{
      const canvas=document.createElement("canvas");
      const scale=Math.min(1,512/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("缩略图生成失败");
      ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const result = canvas.toDataURL("image/jpeg",.76);
      if (!result.startsWith("data:image/jpeg;base64,") || result.length > 360000)
        throw Error("无法生成缩略图，请缩小图片后再试");
      return result;
    }finally{image.close()}
  }
  const scheduled=$derived(["weekly","comments"].includes(task));
  const dirtyPlan=$derived(!!plan&&baseline!==JSON.stringify(plan));
  const dirtyText=$derived(dashboard?.list.some(r=>r.content!==originals[r.id]));
  export const busy=()=>pending;
  export const changed=()=>dirtyPlan||!!dirtyText||!!question.trim();
  async function api<T>(path:string,body?:unknown){
    const r=await request<T>(path ? "/admin/studio/"+path : "/admin/studio",body===undefined?{}:{method:"PUT",body:JSON.stringify(body)});
    if(!r.success)throw Error(r.error||"操作未完成，请重试");
    return r.data as T;
  }
  async function run(action:()=>Promise<void>){
    if(pending)return;
    pending=true;
    try{await action()}catch(e){message(e instanceof Error?e.message:"请重试",true)}finally{pending=false}
  }
  async function load(){
    const next=await api<Dashboard>("");
    plan=structuredClone(next.plan);baseline=JSON.stringify(plan);dashboard=next;
    originals=Object.fromEntries(next.list.map(item=>[item.id,item.content]));
  }
  async function find(){sources=await api<Source[]>("sources?q="+encodeURIComponent(query))}
  onMount(()=>{void run(async()=>{await Promise.all([load(),find()])})});
  async function generate(){
    const args={task,language,question:scheduled||task==="translate"?"":question,sources:scheduled?[]:selected};
    const count=previews.length;
    try{
      if(task==="alt"&&consent&&count){
        while(previews.length){
          batch="配图 "+(count-previews.length+1)+" / "+count;
          await api("generate",{...args,image:previews[0]});
          previews=previews.slice(1);
        }
      }else await api("generate",args);
      question="";consent=false;message("已生成待审稿");
    }finally{batch="";await load()}
  }
  function review(row:RecordItem,state:string){
    void run(async()=>{
      if(state==="approved"&&row.task==="translate"&&!confirm("确认公开这份译文？来源变动后会自动隐藏。"))return;
      await api("review/"+row.id,{state,revision:row.revision,content:row.content});
      originals[row.id]=row.content;row.state=state;row.revision++;
    });
  }
  function copy(text:string){void navigator.clipboard.writeText(text).then(()=>message("已复制"),()=>message("请手动复制",true))}
</script>
<div class="stack">
  <section class="panel stack">
    <div class="row"><h2 class="fill">AI 资料与创作</h2>{#if pending}<progress aria-label="处理中"></progress>{/if}</div>
    <p class="note">使用系统设置中已保存的模型服务。只选取公开文章，包含登录段落或敏感信息的内容不参与。请勿输入私人资料。生成结果先保存为待审稿。</p>
    <fieldset disabled={pending} class="stack">
      <div class="row">
        <select aria-label="任务" bind:value={task} onchange={()=>{selected=[];previews=[];consent=false}}>{#each Object.entries(jobs) as [key,name]}<option value={key}>{name}</option>{/each}</select>
        <select aria-label="语言" bind:value={language}>{#each Object.entries(langs) as [key,name]}<option value={key}>{name}</option>{/each}</select>
      </div>
      {#if !scheduled}
        <form class="row" onsubmit={e=>{e.preventDefault();void run(find)}}>
          <div class="fill"><input aria-label="检索资料" placeholder="按标题、关键词检索公开文章" bind:value={query}/></div>
          <button class="m3-state-layer">检索</button>
        </form>
        <div class="sources">
          {#each sources as s}
            <label><input type="checkbox" value={s.id} bind:group={selected} disabled={!selected.includes(s.id)&&selected.length>=(task==="translate"?1:5)}/>
              {s.title} <small>{s.sample}</small></label>
          {:else}<small>暂无可用资料</small>{/each}
        </div>
        {#if selected.length}<button onclick={()=>selected=[]}>清除所选 · {selected.length}</button>{/if}
        {#if task==="alt"}
          <label>本地配图 · 每批最多 6 张<input type="file" multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onchange={e=>{const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value="";if(files.length)void run(()=>prepare(files))}}/></label>
          {#if previews.length}
            <div class="row">{#each previews as preview}<img width="84" src={preview} alt="将发送的缩略图"/>{/each}<button onclick={()=>{previews=[];consent=false}}>移除图片</button></div>
            <label><input type="checkbox" bind:checked={consent}/>同意逐张发送去除元数据的缩略图至已配置的视觉模型，每张独立生成说明和相册描述并计费。</label>
          {/if}
        {/if}
        {#if task!=="translate"}
          <textarea rows="4" maxlength="3200" bind:value={question} placeholder={task==="alt"?"补充主体、动作与用途。未选择图片时只发送文字。":task==="style"?"填写要改写的文稿，上方勾选范文":"问题、写作需求或待插入内链的文字"}></textarea>
        {:else}<small>一次选择一篇，超过 6000 字自动分段，每段独立计费，全部完成才保存。译文以纯文本展示，不包含原始链接。</small>{/if}
      {:else}<small>统计最近七天的公开数据。评论摘要会把筛选后的公开评论节选发送给模型。</small>{/if}
      {#if ["answers","links","review"].includes(task)}<small>不选来源时，自动查找与问题相关的公开文章，最多 5 篇。</small>{/if}
      <button class="primary m3-state-layer" disabled={!dashboard||dirtyPlan||dirtyText||!!previews.length&&!consent||(!scheduled&&task!=="alt"&&!selected.length&&!(["answers","links","review"].includes(task)&&question.trim()))}
        onclick={()=>run(generate)}>{pending?batch||"处理中…":"生成待审稿"}</button>
    </fieldset>
  </section>
  {#if dashboard&&plan}
    <details class="panel">
      <summary>模型分工与定时任务 · {dashboard.month} UTC · 估算 ${(dashboard.usage.reduce((n,r)=>n+r.cost,0)/1e6).toFixed(4)}</summary>
      <fieldset class="stack" disabled={pending}>
        <p class="note">留空沿用系统模型。使用同一个服务地址。备用模型仅用于生成建议。管理决策及工作台发布沿用工作台授权的模型，写作流不重试。预算按输入字节数、输出上限及少量消息开销预留，失败也计入，实际计费以服务商为准。</p>
        <div class="grid">
          {#each Object.entries(names).filter(([k])=>k!=="moderation") as [k,label]}<label>{label}<input maxlength="150" bind:value={plan.models[k as keyof typeof names]}/></label>{/each}
          <label>备用模型<input maxlength="150" bind:value={plan.backup}/></label>
          <label>估算美元 / 百万单位<input type="number" min="0" step=".01" bind:value={plan.rate}/></label>
          <label>月预算 · 0 不限<input type="number" min="0" step=".01" bind:value={plan.budget}/></label>
        </div>
        <div class="row"><b>每周自动生成</b>
          {#each ["comments","weekly","review"] as k}
            <label><input type="checkbox" value={k} bind:group={plan.weekly}/>{jobs[k as Key]}</label>
          {/each}
        </div>
        <small>以 UTC+8 周一为起点，分时执行。评论摘要会发送公开评论节选。任务只生成待审稿。</small>
        <button disabled={!dirtyPlan||dirtyText} onclick={()=>run(async()=>{await api("plan",{plan,previous:dashboard?.plan});await load();message("已保存")})}>保存分工与预算</button>
        {#each dashboard.usage as r}<p>{r.day} · {names[r.task]} · {r.model} · {r.calls} 次 · 失败 {r.failed} · 预算估算 ${(r.cost/1e6).toFixed(5)}<br/>
          <small>服务商回报 {r.tokens===null?"Token 未提供":r.tokens+" Token（输入 "+(r.input??"—")+" / 输出 "+(r.output??"—")+"，"+r.measured+" 次）"} · {r.billed===null?"费用未提供":"$"+(r.billed/1e6).toFixed(6)+"（"+r.priced+" 次）"}</small></p>{/each}
        {#each dashboard.runs as r}<small>{dateLabel(r.created)} · {jobs[r.task]} · {r.status}</small>{/each}
      </fieldset>
    </details>
    <h2>最近生成与知识纠错</h2>
    {#each dashboard.list as row (row.id)}
      <details class="panel">
        <summary>{jobs[row.task]} · {langs[row.language]} · {dateLabel(row.created)} · {row.stale?"来源已变更":row.state==="draft"?"待复核":row.state==="hidden"?"已撤下":row.task==="translate"?"已公开":"已确认"}</summary>
        <fieldset class="stack" disabled={pending}>
          {#each row.sources as s,i}
            <div class="row"><span class="fill">[{i+1}] {s.title}</span>
              <button onclick={()=>edit("post",s.id)}>检查原文</button>
              {#if !row.stale}<button onclick={()=>copy("["+s.title.replace(/[\[\]]/g,"")+"](/posts/"+encodeURIComponent(s.slug)+"/)")}>复制内链</button>{/if}
            </div>
          {/each}
          <textarea aria-label="复核内容" rows="9" bind:value={row.content} maxlength={row.task==="translate"?160000:24000}></textarea>
          <div class="row">
            <button onclick={()=>copy(row.content)}>复制</button>
            <button onclick={()=>review(row,"draft")}>保存待审稿</button>
            <button disabled={row.stale} class="primary" onclick={()=>review(row,"approved")}>{row.task==="translate"?"确认并公开译文":"确认修订"}</button>
            <button onclick={()=>review(row,"hidden")}>撤下</button>
          </div>
        </fieldset>
      </details>
    {:else}<small>暂无生成结果</small>{/each}
  {/if}
</div>
<style>
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.7rem}
  .sources{display:grid;max-height:16rem;overflow:auto}
  .sources label{display:block;padding:.65rem;border-radius:.8rem;cursor:pointer}
  .sources label:hover,.sources label:has(:checked){background:var(--surface-container-high)}
  .sources small{display:block}
  fieldset{min-width:0;border:none;padding:0}
  progress{width:6rem;height:.32rem;accent-color:var(--primary)}
</style>
