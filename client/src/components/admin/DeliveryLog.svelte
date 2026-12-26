<script lang="ts">
  import { request } from "@/services/api";
  import { deliveryText } from "@i18n/adminDelivery";
  import { noticeKinds,noticeMessage,type DeliveryChannel,type DeliveryRow,type NoticeKind } from "../../../../shared/notification-message";
  let {lang}:{lang:string}=$props();
  let rows=$state.raw<DeliveryRow[]>([]);
  let failed=$state(false),busy=$state(false),more=$state(false);
  let enabled=$state({email:false,feishu:false});
  let channel=$state<DeliveryChannel>("email");
  let kind=$state<NoticeKind>("comments");
  let status=$state<DeliveryRow["result"]|"changed"|"">("");
  let opened=$state(false),loaded=$state(false);
  const t=$derived(deliveryText(lang));
  const preview=$derived(noticeMessage(kind,channel,true));
  const path="/notifications/deliveries";
  async function load(append=false,afterSend=false){
    if(busy)return;
    if(!afterSend) status="";
    busy=true;
    const query=new URLSearchParams({failed:failed?"1":"0"});
    if(append && rows.length)query.set("before",String(rows.at(-1)?.id));
    try {
      const response=await request(path+"?"+query,{cache:"no-store"});
      if(!response.success){status="changed";return;}
      enabled={email:response.email,feishu:response.feishu};
      loaded=true;
      rows=append?[...rows,...response.items]:response.items;
      more=!!response.more;
    } finally {busy=false;}
  }
  async function send(id?:number){
    if(busy || !confirm(id?t.confirmRetry:channel==="email"?t.testHint:t.botHint))return;
    busy=true;status="";
    try {
      const res=await request(path+(id?"/retry":"/test"),{method:"POST",body:JSON.stringify(id?
        {id,confirm:true}:{channel,kind,confirm:true})});
      status=res.success?res.result:res.code==="unconfirmed"?"unconfirmed":"changed";
    } finally {busy=false;}
    await load(false,true);
  }
</script>

<details class="deliveries" bind:open={opened} ontoggle={e=>{if(e.currentTarget.open)void load();}}>
  <summary>{t.title}</summary>
  {#if opened}
    <div class="line">
      <select aria-label={t.channel} disabled={busy} bind:value={channel} onchange={e=>{
        if(e.currentTarget.value==="feishu" && kind==="replies")kind="comments";
      }}>
        <option value="email">{t.email}</option>
        <option value="feishu">{t.feishu}</option>
      </select>
      <select aria-label={t.event} disabled={busy} bind:value={kind}>
        {#each noticeKinds as event}
          {#if event!=="replies" || channel==="email"}<option value={event}>{t[event]}</option>{/if}
        {/each}
      </select>
      <button type="button" class="m3-state-layer send" disabled={busy || !enabled[channel]} onclick={()=>send()}>{t.send}</button>
    </div>
    <div class="sample">
      {#if channel==="email"}<b>{preview.subject}</b>{/if}
      <p>{preview.text}</p>
    </div>
    <small>{loaded && !enabled[channel]?t.inactive:channel==="email"?t.testHint:t.botHint}</small>
    <div class="line">
      <b>{t.history}</b>
      <button type="button" class="m3-state-layer" disabled={busy} aria-pressed={failed} onclick={()=>{failed=!failed;rows=[];void load();}}>{t.failed}</button>
      <button type="button" class="m3-state-layer" disabled={busy} onclick={()=>load()}>{t.refresh}</button>
    </div>
    {#if status}<p role="status" class:issue={status!=="accepted"}>{t[status]}</p>{/if}
    <ul aria-busy={busy}>
      {#each rows as row (row.id)}
        <li>
          <div>
            <b>{t[row.kind]} · {t[row.channel]} {#if row.test} · {t.sample}{/if}</b>
            <small>#{row.id} · {new Date(1000*row.createdAt).toLocaleString(lang.replace("_","-"))} · {row.attempt}/3</small>
          </div>
          <span class:issue={row.result!=="accepted"}>{t[row.result]}</span>
          {#if row.retried}<small>{t.retried}</small>
          {:else if row.result!=="accepted" && row.attempt<3}
            <button type="button" class="m3-state-layer" disabled={busy} onclick={()=>send(row.id)}>{t.retry}</button>
          {/if}
        </li>
      {:else}
        {#if loaded && !busy}<li>{t.empty}</li>{/if}
      {/each}
    </ul>
    {#if more}<button type="button" class="m3-state-layer" disabled={busy} onclick={()=>load(true)}>{t.load}</button>{/if}
  {/if}
</details>
<style>
  .deliveries { margin-top:1.25rem; padding-top:.75rem; border-top:1px solid var(--outline-variant); font-size:.88rem; }
  summary { font-weight:700; cursor:pointer; padding:.75rem 0; }
  .line,li { display:flex; gap:.65rem; align-items:center; flex-wrap:wrap; margin:.6rem 0; }
  li { padding-block:.65rem; border-bottom:1px solid var(--outline-variant); }
  li div,.line b { margin-inline-end:auto; }
  button,select { padding:.55rem 1rem; min-height:2.75rem; border-radius:1rem; background:var(--surface-container); }
  button[aria-pressed=true],.sample { color:var(--on-primary-container); background:var(--primary-container); }
  button.send { color:var(--on-primary); background:var(--primary); }
  button:disabled { opacity:.48; }
  .sample { border-radius:1rem; padding:1rem; margin-block:.8rem; line-height:1.65; }
  small { display:block; color:var(--on-surface-variant); font-size:.8rem; }
  .issue { color:var(--error); }
</style>
