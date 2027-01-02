<script lang="ts">
  import { onMount,tick } from "svelte";
  import { authStore } from "@/stores/auth";
  import {labels} from "@i18n/reading-tools";
  import {tools} from "@services/reader-tools";
  import {changes} from "@utils/paragraph-changes";
  import {normalizePermissionLang} from "@i18n/permission";
  import {getCurrentLang} from "@i18n/current-language";
  const diffText={
    zh_CN:["记住当前公开版本","对比上次记录","清除记录","处新增或变化","仅在此设备保存段落指纹"],
    zh_TW:["記住目前公開版本","對比上次記錄","清除記錄","處新增或變更","僅於此裝置儲存段落指紋"],
    en:["Remember public version","Compare paragraphs","Forget","new or changed","Paragraph fingerprints stay on this device"],
    ja:["公開版を記録","前回と比較","記録を削除","件の追加・変更","この端末に段落の指紋のみを保存"]
  }[normalizePermissionLang(getCurrentLang())];
  let comparison=$state.raw<ReturnType<typeof changes>>(),different=$state.raw<HTMLElement[]|null>(null),restricted=$state(true);
  async function compare(save:boolean){
    const g=generation;
    const diff=await comparison?.compare(save);
    if(!diff||g!==generation||!root)return;
    different=save?null:diff;
    if(save)comparison=changes(root,id,uid);
  }
  $effect(()=>{
    const items=different;
    items?.forEach(el=>el.setAttribute("data-updated-paragraph",""));
    return ()=>items?.forEach(el=>el.removeAttribute("data-updated-paragraph"));
  });
  import { browserStorage } from "@utils/browser-storage";
  let {id}:{id:number}=$props();
  const t=labels();
  let host:HTMLDivElement,root:HTMLElement|null=null;
  let selection=$state(""),expanded=$state(false),focus=$state(false),hideMascot=$state(false),color=$state("theme");
  let font=$state(18),line=$state(1.9),width=$state(760);
  let busy=$state(false),error=$state(""),draft=$state(""),data=$state<any>(),verified=$state(false);
  let answers=$state<number[]>([]),selected=$state<number>(),ends=$state(""),question=$state(""),choices=$state(""),multiple=$state(false),members=$state(true);
  let summary=$state(""),details=$state(""),version=$state("");
  const uid=$derived(authStore.user?.id);
  const poll=$derived(data?.poll);
  let generation=0;
  const stamp=()=>Math.floor(Date.now()/1000);
  function visible(){return root?.dataset.publicRead==="post:"+id&&!!root.querySelector(".custom-md")}
  async function refresh(body?:object){
    if(!visible()||busy)return;
    const g=generation;
    busy=true;error="";
    try{
      const path="post/"+id;
      if(body){
        const written=await tools(path,body);
        if(!written.success)throw Error(written.error||t[34]);
        if(g!==generation)return;
        draft=selection=summary=details=version="";answers=[];selected=undefined;
      }
      const r=await tools(path);
      if(!r.success)throw Error(r.error||t[34]);
      if(visible()&&generation===g&&root){
        data=r.data; comparison=changes(root,id,uid);
      }
    }catch(e){if(g===generation)error=e instanceof Error?e.message:t[34]}
    finally{if(g===generation)busy=false}
  }
  function locate(excerpt:string){
    const body=root?.querySelector(".custom-md");
    if(!body)return;
    const nodes=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    let start=0,text="",node:Node|null;
    const index:{node:Node;at:number}[]=[];
    while((node=nodes.nextNode())){index.push({node,at:text.length});text+=node.textContent||""}
    start=text.indexOf(excerpt);
    if(start<0){error=t[37];return}
    const range=document.createRange();
    for(const p of index){
      if(p.at<=start)range.setStart(p.node,start-p.at>(p.node.textContent?.length||0)?0:start-p.at);
      if(p.at<=start+excerpt.length&&(p.node.textContent?.length||0)>=start+excerpt.length-p.at){
        range.setEnd(p.node,start+excerpt.length-p.at);break;
      }
    }
    window.getSelection()?.removeAllRanges();window.getSelection()?.addRange(range);
    range.startContainer.parentElement?.scrollIntoView({block:"center"});
  }
  function quote(){
    if(restricted)return;
    const event=new CustomEvent("shirine:quote",{cancelable:true,detail:{target:"post:"+id,excerpt:selection}});
    if(window.dispatchEvent(event))error=t[36];else{draft=selection="";expanded=false}
  }
  function capture(){
    const s=getSelection();
    if(!visible()||!s?.rangeCount||s.isCollapsed||!root?.querySelector(".custom-md")?.contains(s.getRangeAt(0).commonAncestorContainer))return;
    const text=s.toString().trim();
    if(text)selection=text.slice(0,400);
  }
  onMount(()=>{
    root=host.closest("[data-public-read],[data-locked-read]");
    const ready=()=>{verified=visible();restricted=root?.dataset.protectedContent==="true";if(verified&&expanded)void refresh()};
    ready();root?.addEventListener("shirine:reading-ready",ready);
    document.addEventListener("selectionchange",capture);
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape")focus=false};
    window.addEventListener("keydown",key);
    try{
      const v=JSON.parse(browserStorage.getItem("shirine:focus")||"{}");
      if(v.font>=15&&v.font<=26)font=v.font;
      if(v.width>=500&&v.width<=1050)width=v.width;
      if(v.line>=1.4&&v.line<=2.6)line=v.line;
      if(["theme","paper","night"].includes(v.color))color=v.color;
      hideMascot=v.hideMascot===true;
    }catch{}
    return ()=>{generation++;document.removeEventListener("selectionchange",capture);window.removeEventListener("keydown",key);root?.removeEventListener("shirine:reading-ready",ready)};
  });
  $effect(()=>{
    const actor=uid;
    generation++;data=undefined;comparison=undefined;different=null;busy=false;selection=draft=error="";
    void tick().then(()=>{if(actor===uid&&expanded)void refresh()});
  });
  $effect(()=>{
    if(!focus)return;
    const el=document.documentElement;
    el.dataset.readFocus=color;el.toggleAttribute("data-focus-mascot-off",hideMascot);
    el.style.setProperty("--focus-text",font+"px");el.style.setProperty("--focus-width",width+"px");el.style.setProperty("--focus-line",String(line));
    browserStorage.setItem("shirine:focus",JSON.stringify({font,width,line,color,hideMascot}));
    return ()=>{delete el.dataset.readFocus;el.removeAttribute("data-focus-mascot-off");for(const prop of ["text","width","line"])el.style.removeProperty("--focus-"+prop)};
  });
</script>
<div bind:this={host} class="toolbox">
  {#if verified}
    <div class="row">
      <button type="button" aria-pressed={focus} onclick={()=>focus=!focus}>{focus?t[31]:t[1]}</button>
      <button type="button" aria-expanded={expanded} onclick={()=>{expanded=!expanded;if(expanded)void refresh()}}>{t[0]} · {t[59]}</button>
    </div>
    {#if focus}
      <div class="row">
        <label>{t[2]} {font}<input type="range" min="15" max="26" bind:value={font}/></label>
        <label>{t[3]} {line}<input type="range" min="1.4" max="2.6" step=".1" bind:value={line}/></label>
        <label>{t[4]} {width}<input type="range" min="500" max="1050" step="10" bind:value={width}/></label>
        <label>{t[5]}<select bind:value={color}><option value="theme">{t[54]}</option><option value="paper">{t[55]}</option><option value="night">{t[56]}</option></select></label>
        <label><input type="checkbox" checked={!hideMascot} onchange={e=>hideMascot=!e.currentTarget.checked}/>{t[6]}</label>
      </div>
    {/if}
    {#if selection&&!expanded}
      <button class="quick" type="button" onclick={()=>{expanded=true;void refresh();void tick().then(()=>host.scrollIntoView({block:"center"}))}}>{t[35]} · {t[0]}</button>
    {/if}
    {#if expanded}
      <section>
        <small>{t[7]}</small>
        {#if selection}<blockquote>{selection}</blockquote>
          <textarea rows="2" maxlength="1200" placeholder={t[8]+" / "+t[9]} bind:value={draft}></textarea>
          <div class="row">
            {#if uid}
              <button disabled={busy} onclick={()=>refresh({action:"note",excerpt:selection,note:draft})}>{t[8]}</button>
              <button disabled={busy||!draft.trim()} onclick={()=>refresh({action:"report",excerpt:selection,note:draft})}>{t[9]}</button>
            {:else}<button onclick={()=>authStore.openAuthModal()}>{t[33]}</button>{/if}
            {#if !restricted}<button disabled={busy} onclick={quote}>{t[10]}</button>{/if}<button onclick={()=>selection=""}>×</button>
          </div>
        {/if}
        {#if busy}<progress></progress>{/if}
        {#if error}<p role="alert">{error}</p>{/if}
        {#each Object.entries(data?.translations||{}) as [language,body]}
          <details><summary>文 / A · {language}</summary><div style="white-space:pre-wrap">{String(body)}</div></details>
        {/each}
        {#each data?.marks||[] as mark}
          <article><small>{mark.kind==="note"?t[8]:mark.status==="open"?t[29]:t[30]}</small><blockquote>{mark.excerpt}</blockquote><p>{mark.note}</p>
            <button onclick={()=>locate(mark.excerpt)}>{t[13]}</button><button disabled={busy} onclick={()=>confirm(t[50])&&refresh({action:"remove",mark:mark.id})}>{t[12]}</button></article>
        {/each}
        {#if poll}
          <article>
            <b>{poll.question} · {poll.voters} {t[27]}</b>
            <small>{t[18]} {new Date(poll.deadline*1000).toLocaleString()}</small>
            {#each poll.choices as option,i}
              <label>
                {#if !poll.voted&&poll.deadline>stamp()}
                  {#if poll.multiple}<input type="checkbox" bind:group={answers} value={i}/>{:else}<input type="radio" bind:group={selected} value={i}/>{/if}
                {/if}
                {option} · {poll.totals[i]}
              </label>
              <progress max={Math.max(1,poll.voters)} value={poll.totals[i]}></progress>
            {/each}
            {#if poll.voted}<p>{t[58]}</p>{:else if poll.deadline<=stamp()}<p>{t[32]}</p>
            {:else if poll.members&&!uid}<button onclick={()=>authStore.openAuthModal()}>{t[57]}</button>
            {:else}<button disabled={busy||(!answers.length&&selected===undefined)} onclick={()=>refresh({action:"vote",poll:poll.id,selected:poll.multiple?answers:[selected]})}>{t[15]}</button>{/if}
            {#if data.editor&&poll.deadline>stamp()}<button disabled={busy} onclick={()=>confirm(t[26]+"?")&&refresh({action:"close",poll:poll.id})}>{t[26]}</button>{/if}
          </article>
        {:else if data?.editor}
          <details><summary>{t[19]}</summary>
            <input placeholder={t[20]} maxlength="160" bind:value={question}/>
            <textarea rows="3" placeholder={t[21]} bind:value={choices}></textarea>
            <label><input type="checkbox" bind:checked={members}/>{t[16]}</label>
            <label><input type="checkbox" bind:checked={multiple}/>{t[17]}</label>
            <label>{t[18]}<input type="datetime-local" bind:value={ends}/></label>
            <button disabled={busy||!question.trim()||!choices||!ends} onclick={()=>refresh({action:"poll",question,choices:choices.trim().split("\n"),members,multiple,deadline:Math.floor(Date.parse(ends)/1000)})}>{t[19]}</button>
          </details>
        {/if}
        {#if uid&&!restricted}
          {#key uid+"-"+id}{#await import("./VersionComparison.svelte") then {default: Compare}}<Compare {id}/>{/await}{/key}
        {/if}
        {#if comparison}
          <details>
            <summary>{diffText[1]} {different?" · "+different.length:""}</summary>
            <small>{diffText[4]}</small>
            <div class="row">
              {#if comparison.prior}<button onclick={()=>compare(false)}>{diffText[1]}</button>
                <button onclick={()=>{comparison?.forget();different=null;if(root)comparison=changes(root,id,uid)}}>{diffText[2]}</button>{/if}
              <button onclick={()=>compare(true)}>{diffText[0]}</button>
            </div>
            {#if different}<p>{different.length} {diffText[3]}</p>
              {#each different as el}<button onclick={()=>el.scrollIntoView({block:"center"})}>{el.textContent?.slice(0,42)}</button>{/each}
            {/if}
          </details>
        {/if}
        {#each data?.notes||[] as log}
          <details>
            <summary>{t[14]} · {log.version} · {log.summary}</summary>
            <small>{new Date(log.created*1000).toLocaleDateString()}</small>
            {#each log.details.split("\n") as line}<p class:added={line.startsWith("+")} class:removed={/^[-−]/.test(line)}>{line}</p>{/each}
            {#if data.editor}<button disabled={busy} onclick={()=>confirm(t[50])&&refresh({action:"withdraw",noteId:log.id})}>{t[12]}</button>{/if}
          </details>
        {/each}
        {#if data?.editor}
          <details><summary>{t[22]}</summary>
            <input placeholder={t[23]} maxlength="40" bind:value={version}/><input placeholder={t[24]} maxlength="240" bind:value={summary}/>
            <textarea rows="4" placeholder={t[25]} maxlength="3000" bind:value={details}></textarea>
            <button disabled={busy||!version||!summary||!details} onclick={()=>confirm(t[22]+"?")&&refresh({action:"release",version,summary,details})}>{t[22]}</button>
          </details>
        {/if}
        {#if data?.links?.length}<strong>{t[28]}</strong>
          {#each data.links as link}<a href={"/posts/"+encodeURIComponent(link.slug)+"/"}>{link.title}</a>{/each}
        {/if}
      </section>
    {/if}
  {/if}
</div>
<style>
  :global([data-updated-paragraph]){box-shadow: -3px 0 var(--primary);background:color-mix(in srgb,var(--primary) 9%,transparent)}
  .toolbox{min-width:0;overflow-wrap:anywhere;font-size:.92rem}
  .row{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.5rem 0}
  section,article,details[open]{padding:1rem;background:var(--surface-container-low);border-radius:1rem;margin-block:.65rem}
  summary,button{cursor:pointer;padding:.62rem .9rem;min-height:44px;color:var(--primary);font-weight:600}
  button{border-radius:2rem;background:var(--surface-container);margin:.18rem}
  button:is(:hover,[aria-pressed=true]),.quick{background:var(--primary-container);color:var(--on-primary-container)}
  button:disabled{opacity:.55}
  .quick{position:fixed;bottom:5rem;inset-inline-end:1.5rem;z-index:80;box-shadow:0 .3rem 1rem #0002}
  select,input:not([type=range],[type=radio],[type=checkbox]),textarea{background:var(--surface);color:var(--on-surface);border-radius:.8rem;padding:.7rem;width:100%;margin:.3rem 0}
  label{display:flex;gap:.5rem;align-items:center;min-height:42px;flex-wrap:wrap}
  input,progress{accent-color:var(--primary)}progress{height:.4rem;width:100%}
  a,small{display:block;padding:.35rem 0}a{color:var(--primary)}
  blockquote{padding:.45rem 1rem;margin:.6rem 0;border-inline-start:3px solid var(--primary);color:var(--on-surface-variant)}
  .added{background:var(--primary-container);color:var(--on-primary-container)}.removed{color:var(--error)}
  :global(html[data-read-focus] :is(#sidebar,#sidebar-secondary,#top-row)),:global(html[data-focus-mascot-off] #shirine-mascot){display:none!important}
  :global(html[data-read-focus] #main-grid){display:block!important;width:min(var(--focus-width),100%)!important;margin-inline:auto!important}
  :global(html[data-read-focus] .custom-md :is(p,li,blockquote)){font-size:var(--focus-text)!important;line-height:var(--focus-line)!important}
  :global(html[data-read-focus] .custom-md){padding:clamp(.5rem,3vw,2rem);border-radius:1rem}
  :global(html[data-read-focus=paper] .custom-md){background:#faf3e3;--on-surface:#42392d;--on-surface-variant:#534839;color:#42392d}
  :global(html[data-read-focus=night] .custom-md){background:#151d2c;--on-surface:#dee6f6;--on-surface-variant:#cad5ed;color:#dee6f6}
  :global(html[data-read-focus]:is([data-read-focus=paper],[data-read-focus=night]) .custom-md :is(p,li,h1,h2,h3,h4)){color:var(--on-surface)!important}
</style>