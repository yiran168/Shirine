<script lang="ts">
  import {authStore} from "../../stores/auth";
  import {request,readerHeaders} from "@services/api";
  import {labels} from "@i18n/reading-tools";
  import {tools,enableTrail,trailEnabled} from "@services/reader-tools";
  import {albumPath} from "@utils/album-path";
  import {momentLink} from "@utils/moment-link";
  import {onMount} from "svelte";
  let {uid}:{uid:number}=$props();
  import {securityText} from "@services/second-factor";
  const t=labels(),security=securityText();
  let historyOn=$state(false),waiting=$state(false),error=$state(""),tab=$state(0),history=$state<any[]>([]),offset=$state(0),more=$state(false);
  let groups=$state<{name:string;items:any[]}[]>([]);
  onMount(()=>{historyOn=trailEnabled(uid)});
  function href(r:any){
    const [kind,raw]=String(r.target||"").split(":");
    const type=r.kind||kind,id=r.kind?r.id:Number(raw);
    if(!id||!r.title)return "";
    const link=type==="post"?"/posts/"+encodeURIComponent(r.slug)+"/":type==="moment"?momentLink(id):albumPath({id,slug:r.slug});
    return link+(r.target&&r.kind===undefined?"#discussion-"+r.target+"-comment-"+r.id:"");
  }
  async function load(next:number,n=0,remove?:string){
    if(waiting||uid!==authStore.user?.id)return;
    waiting=true;error="";tab=next;
    try{
      if(next===39){
        if(remove&&!(await tools("trail",{remove:true,key:remove})).success)throw Error();
        const r=await tools("trail?offset="+n);
        if(!r.success)throw Error();
        history=r.data;more=r.more;offset=n;
      }else{
        const headers=readerHeaders(uid);
        const [r,a,b]=await Promise.all([tools("messages"),request("/discussions/activity?view=replies",{headers}),request("/reading/updates",{headers})]);
        if(!r.success||!a.success||!b.success)throw Error();
        groups=[a.data,r.data.likes,b.data,r.data.events,r.data.applications].map((items,i)=>({name:t[44+i],items:items||[]}));
      }
    }catch{error=t[34]}finally{waiting=false}
  }
</script>
<div class="center">
  {#each [38,39] as mode}
    <button class="m3-state-layer" type="button" disabled={waiting} aria-expanded={tab===mode} onclick={()=>tab===mode?tab=0:load(mode)}>{t[mode]}</button>
  {/each}
  {#if waiting}<progress></progress>{:else if error}<p role="alert">{error}</p>
  {:else if tab===39}
    <label><input type="checkbox" bind:checked={historyOn} onchange={e=>enableTrail(uid,e.currentTarget.checked)}/> {t[40]}</label>
    {#each history as row}
      <div>{#if href(row)}<a data-no-swup href={href(row)} onclick={()=>authStore.closeUserDrawer()}>{row.title}</a>{:else}{t[51]}{/if}
        <small>{new Date(row.visited*1000).toLocaleDateString()}</small>
        <button type="button" onclick={()=>load(39,offset,row.target)}>{t[12]}</button></div>
    {:else}<small>{t[49]}</small>{/each}
    <div><button type="button" disabled={!offset} onclick={()=>load(39,offset-8)}>{t[42]}</button>
      <button type="button" disabled={!more} onclick={()=>load(39,offset+8)}>{t[43]}</button>
      <button type="button" onclick={()=>confirm(t[50])&&load(39,0,"all")}>{t[41]}</button></div>
  {:else if tab===38}
    {#each groups as group}
      <details open={!!group.items.length}>
        <summary>{group.name} · {group.items.length}</summary>
        {#each group.items as row}
          <article>
            {#if href(row)}<a data-no-swup href={href(row)} onclick={()=>authStore.closeUserDrawer()}>{row.title} {row.unread?"●":""}</a>
            {:else}<b>{row.name||row.label} {row.unfamiliar?security[row.unfamiliar]:""} {row.unread?"●":""}</b>{/if}
            <p>{row.content||row.reason||""}{row.likes?" ♥ "+row.likes:""}{row.accepted===1?" ✓":row.accepted===0?" · "+t[29]:""}</p>
            <small>{new Date((row.createdAt||row.created)*1000).toLocaleDateString()}</small>
          </article>
        {:else}<small>{t[49]}</small>{/each}
      </details>
    {/each}
  {/if}
</div>
<style>
  .center{display:flex;gap:.5rem;flex-wrap:wrap;padding-block:.6rem}
  details,div div,label{width:100%;overflow-wrap:anywhere}
  div div{display:flex;align-items:center;gap:.5rem;justify-content:space-between;flex-wrap:wrap}
  summary,button{cursor:pointer;min-height:44px;padding:.6rem .85rem;border-radius:1rem;background:var(--surface-container);color:var(--on-surface)}
  button[aria-expanded=true]{background:var(--primary-container);color:var(--on-primary-container)}
  article{padding:.5rem;border-bottom:1px solid var(--outline-variant)}a{color:var(--primary)}small{color:var(--on-surface-variant)}
</style>