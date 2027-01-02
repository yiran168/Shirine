<script lang="ts">
  import {onMount,untrack} from "svelte";
  import { workspace } from "./workspace-context";
  import { stableEditorMedia } from "@utils/media-library";
  import { normalizePermissionLang } from "@i18n/permission";
  let {kind,form,lang,enabled,restore}:{kind:"page"|"album";form:{id:number;[name:string]:unknown};lang:string;enabled:boolean;restore:(data:Record<string,unknown>)=>void}=$props();
  const {request}=workspace();
  const text=$derived({
    zh_CN:["有一份私人暂存稿","恢复内容","丢弃","正在暂存…","已暂存 · 保留 30 天","暂存未完成，请保留页面并手动保存","恢复会替换当前内容，发布状态、权限和密码保持不变。"],
    zh_TW:["有一份私人暫存稿","還原內容","捨棄","正在暫存…","已暫存 · 保留 30 天","暫存未完成，請手動儲存","還原會取代目前內容，發佈狀態、權限和密碼保持不變。"],
    en:["Private draft available","Restore","Discard","Saving…","Saved for 30 days","Could not save draft. Save manually.","Replace content? Access, passwords and publication notice stay unchanged."],
    ja:["非公開の下書きがあります","復元","破棄","保存中…","30日間保存済み","下書きを保存できません。手動で保存してください","内容を置き換えますか？公開状態、権限、パスワードは変更しません。"]
  }[normalizePermissionLang(lang)]);
  const path=untrack(()=>"/admin/editions/desk/resume/"+kind+"/"+form.id);
  const fields=untrack(()=>kind==="album"?["title","description","cover","coverFocus","photosText","layout","tagsText","slug","columns"]:["title","content","icon","slug"]);
  const collect=()=>JSON.stringify(Object.fromEntries(fields.map(f=>[f,form[f]])));
  let baseline=untrack(collect),previous=baseline, revision="", closed=false;
  let ready=$state(false),notice=$state(-1),waiting=$state.raw<Record<string,unknown>|null>(null),time=$state(0),sending=$state(false);
  function put(body:object){return request(path,{method:"PUT",body:JSON.stringify({revision,...body})})}
  export function clear(saved=false){
    closed=true;
    if((saved||!waiting)&&revision&&!sending)void put({discard:true});
  }
  onMount(()=>{
    void request<{payload:Record<string,unknown>;updated:number;revision:string}>(path).then(r=>{
      if(closed||!r.success){notice=5;return}
      if(r.data){
        revision=r.data.revision;time=r.data.updated;
        const payload=r.data.payload;
        for(const key of fields)if(typeof payload[key]==="string"&&["photosText","content","cover"].includes(key))payload[key]=stableEditorMedia(payload[key] as string);
        waiting=payload;
      }
      ready=true;
    });
  });
  function recover(){
    if(!waiting||!confirm(text[6]))return;
    restore(waiting);previous=collect();waiting=null;notice=4;
  }
  async function discard(){
    if(sending||!confirm(text[2]+"?"))return;
    sending=true;
    const r=await put({discard:true});
    if(r.success){revision="";waiting=null;notice=-1;previous=baseline;}else notice=5;
    sending=false;
  }
  async function save(value:string){
    if(closed||sending||value===previous)return;
    sending=true;notice=3;
    const r=await put(value===baseline?{discard:true}:{payload:JSON.parse(value)});
    if(r.success){revision=r.revision||"";previous=value;notice=revision?4:-1;}
    else {notice=5;ready=false;}
    sending=false;
    if(closed&&revision)void put({discard:true});
  }
  $effect(()=>{
    const value=collect();
    if(!ready||waiting||sending||!enabled||value===previous)return;
    const timer=setTimeout(()=>void save(value),850);
    return ()=>clearTimeout(timer);
  });
</script>
{#if waiting}
  <aside><span>{text[0]} · {new Date(time*1000).toLocaleString()}</span>
  <button type="button" disabled={!enabled||sending} onclick={recover}>{text[1]}</button>
  <button type="button" disabled={!enabled||sending} onclick={discard}>{text[2]}</button></aside>
{/if}
{#if notice>=3}<small role="status" class:error={notice===5}>{text[notice]}</small>{/if}
<style>
  aside{background:var(--secondary-container);color:var(--on-secondary-container);padding:.6rem .9rem;border-radius:1rem;display:flex;gap:.55rem;flex-wrap:wrap;align-items:center}
  span{flex:1 1 10rem}button{min-height:44px;font-weight:600;padding-inline:.5rem}small{color:var(--on-surface-variant)}.error{color:var(--error)}
</style>