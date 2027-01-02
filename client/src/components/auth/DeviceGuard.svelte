<script lang="ts">
  import { request } from "@services/api";
  import { factorText, securityText } from "@services/second-factor";
  import { onMount } from "svelte";
  const t=factorText(),security=securityText();
  async function seen(id:number){
    if(busy)return;
    busy=true;
    try{
      const r=await request("/auth/devices/"+id+"/seen",{method:"PUT",body:"{}"});
      if(r.success)await load();else error=t[20];
    }finally{busy=false}
  }
  let devices=$state.raw<{id:number;label:string;current:number;active:number;unfamiliar:number;unread:number;created:number}[]>([]);
  let busy=$state(false), error=$state(""), allowed=$state(false), enabled=$state(false), saved=$state(false);
  let password=$state(""), code=$state(""), key=$state(""), id="", codes=$state<string[]>([]);
  async function load(){
    const [d,f]=await Promise.all([request("/auth/devices"),request("/auth/factors")]);
    if(!d.success||!f.success){error=d.error||f.error||t[20];return;}
    devices=d.data;allowed=f.available;enabled=f.enabled;saved=f.passkey;
  }
  onMount(()=>{void load()});
  async function revoke(n:number){
    if(busy||!confirm(t[17]))return;busy=true;
    const r=await request("/auth/devices/"+n,{method:"DELETE"});
    error=r.success?"":r.error||t[20];await load();busy=false;
  }
  async function manage(action:string){
    if(busy||!password||(action==="disable"&&!confirm(t[22])))return;
    busy=true;error="";
    const run=(extra:object)=>request("/auth/factors/manage",{method:"POST",body:JSON.stringify({password,code,id,action,...extra})});
    try{
      let r=await run({});
      if(!r.success){key="";throw Error();}
      if(action==="begin"){id=r.id;key=r.secret;return;}
      if(action==="enable"){codes=r.codes;key="";}
      if(action==="disable")location.reload();
      if(action==="register"){
        const { startRegistration }=await import("@simplewebauthn/browser");
        r=await run({id:r.id,action:"finish",response:await startRegistration({optionsJSON:r.options})});
        if(!r.success)throw Error();
        await load();
      }
      password="";
    }catch{error=t[20]}finally{code="";busy=false}
  }
</script>
<div class="guard">
  {#if devices.some(d=>d.unread)}<p role="status">{security[5]}</p>{/if}
  <details>
    <summary>{t[0]} {devices.some(d=>d.unread)?"●":""}</summary>
    <small>{t[4]}</small>
    {#each devices as d}
      <article><b>{d.label}</b>
        <small>{new Date(d.created*1000).toLocaleString()}</small>
        {#if d.unfamiliar}<span>{security[d.unfamiliar]}</span>{/if}
        {#if d.unread}<button type="button" disabled={busy} onclick={()=>seen(d.id)}>{security[4]}</button>{/if}
        {#if d.current}<strong>{t[1]}</strong>{:else if d.active}<button type="button" disabled={busy} onclick={()=>revoke(d.id)}>{t[2]}</button>{:else}<small>{t[21]}</small>{/if}
      </article>
    {/each}
  </details>
  {#if allowed}
    <details>
      <summary>{t[5]} {enabled?"✓":""}</summary>
      {#if codes.length}
        <p role="status">{t[11]}</p><pre>{codes.join("\n")}</pre>
        <button type="button" onclick={()=>location.reload()}>{t[19]}</button>
      {:else}
        <label>{t[6]}<input type="password" autocomplete="current-password" bind:value={password} maxlength="128"/></label>
        {#if key}<p>{t[18]}</p><code>{key}</code>{/if}
        {#if enabled||key}
          <label>{t[7]}<input bind:value={code} autocomplete="one-time-code" autocapitalize="off" maxlength="20"/></label>
        {/if}
        {#if enabled}
          <button type="button" disabled={busy||!code||!password} onclick={()=>manage("register")}>{t[12]} {saved?"✓":""}</button>
          <button type="button" disabled={busy||!code||!password} onclick={()=>manage("disable")}>{t[10]}</button>
        {:else}
          <button type="button" disabled={busy||!password||!!key&&!code} onclick={()=>manage(key?"enable":"begin")}>{key?t[9]:t[8]}</button>
        {/if}
      {/if}
    </details>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</div>
<style>
  .guard{width:100%;display:grid;gap:.5rem;min-width:0}
  details,article{border-radius:1rem;background:var(--surface-container);padding:.7rem;min-width:0}
  summary{cursor:pointer;font-weight:650;padding:.35rem}
  article{display:grid;gap:.25rem;background:var(--surface);margin-block:.5rem}
  code,pre{overflow-wrap:anywhere;white-space:pre-wrap;user-select:all}
  small{color:var(--on-surface-variant)}
  button,input{border-radius:.85rem;padding:.6rem .85rem;width:100%;margin-block:.35rem;background:var(--surface);min-height:44px}
  button,strong,span{color:var(--primary)}button{cursor:pointer;background:var(--primary-container);color:var(--on-primary-container)}
  button:disabled{opacity:.6}
</style>