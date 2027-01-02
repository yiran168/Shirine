<script lang="ts">
  import {onMount} from "svelte";
  import {showModalDialog,dialogExit} from "@utils/modal-dialog";
  import {getAdminText} from "@i18n/adminI18n";
  import {editionEntryText} from "@i18n/editionEntry";
  import {adminTabs,canOpenTab,type AdminTab} from "./admin-tabs";
  import {workspace} from "./workspace-context";
  type Hit={kind:string;id:number;title:string;target:string};
  let {lang,editor,manager,select,open,t,close}:{
    lang:string;editor:boolean;manager:boolean;select:(tab:AdminTab)=>void;open:(hit:Hit)=>void;
    t:string[];close:()=>void;
  }=$props();
  const {request}=workspace();
  const at=$derived(getAdminText(lang));
  let term=$state(""),rows=$state<Hit[]>([]),waiting=$state(false),failure=$state(false);
  const links=$derived(adminTabs.flatMap(tab=>tab.key==="ai"||!canOpenTab(tab.key,manager,editor)?[]:
    [{tab:tab.key,label:tab.key==="comments"?at.inbox.title:tab.key==="editions"?editionEntryText(lang).workspace:at[tab.key]}]));
  const panels=$derived(links.filter(x=>x.label.toLowerCase().includes(term.trim().toLowerCase())));
  const options=[
    ["account-settings-title","账号注册 · Registration"],["oauth-settings-title","OAuth · 第三方登录"],["turnstile-settings-title","Turnstile · 人机验证"],
    ["verify-comments-hint","评论验证 · Comments"],["email-settings-title","邮箱验证码 · SMTP"],["sms-settings-title","手机短信 · SMS"],
    ["checkin-settings-title","签到积分 · Check-in"],["storage-settings-title","存储桶 · R2 / S3"],["domain-settings-title","域名 · Domain"],
    ["config-system-ai-model","AI 模型 · Model"],["config-site-title","网站标题 · Title"],["config-site-lang","语言 · Language"],
    ["settings-liquid-glass","液态玻璃 · Glass"],["cursor-settings","鼠标特效 · Cursor"],["config-system-live2d-model","看板娘 · Live2D"],
    ["banner-settings-title","横幅 / 壁纸 · Banner"],["settings-github-url","GitHub"],["profile-settings-title","站长名片 / 头像 · Profile"],
    ["announcement-settings-title","公告 · Announcement"],["config-site-music-provider","音乐 · Music"],["config-site-music-return","自动播放 / 断点 · Autoplay"],
  ];
  const settings=$derived(manager&&term.trim()?options.filter(([,label])=>label.toLowerCase().includes(term.trim().toLowerCase())):[]);
  const labels=$derived<Record<string,string>>({media:at.media,post:at.posts,moment:at.moments,album:at.albums,page:at.pages,comment:at.inbox.title,user:at.users});
  let field=$state<HTMLInputElement>();
  onMount(()=>{field?.focus()});
  $effect(()=>{
    const q=term.trim();
    rows=[];failure=false;waiting=!!q;
    if(!q)return;
    const controller=new AbortController();
    const timer=window.setTimeout(async()=>{
      const result=await request<Hit[]>("/admin/ops/search?q="+encodeURIComponent(q),{signal:controller.signal});
      if(controller.signal.aborted)return;
      failure=!result.success;rows=result.data||[];waiting=false;
    },200);
    return ()=>{clearTimeout(timer);controller.abort()};
  });
</script>
  <dialog use:showModalDialog out:dialogExit aria-label={t[0]} oncancel={()=>close()}>
    <header><input type="search" bind:this={field} aria-label={t[1]} placeholder={t[1]} maxlength="100" bind:value={term}/>
      <button onclick={()=>close()} aria-label={t[2]}>×</button></header>
    <div>
      {#each panels as p}<button class="m3-state-layer" onclick={()=>{close();select(p.tab)}}>{p.label}</button>{/each}
      {#each settings as [target,title]}<button class="m3-state-layer" onclick={()=>{close();open({kind:"setting",id:0,title,target})}}><small>{at.settings}</small> {title}</button>{/each}
      {#each rows as hit}<button class="m3-state-layer" onclick={()=>{close();open(hit)}}>
        <small>{labels[hit.kind]}{hit.id?" #"+hit.id:""}</small> {hit.title}
      </button>{/each}
      {#if waiting}<progress aria-label={t[0]}></progress>{:else if failure}<p>{t[4]}</p>{:else if !panels.length&&!settings.length&&!rows.length}<p>{t[3]}</p>{/if}
    </div>
  </dialog>
<style>
  header,dialog button{display:flex;align-items:center;gap:.6rem}
  dialog button{padding:.65rem .9rem;min-height:44px;text-align:start;border-radius:1rem}
  small{color:var(--primary);font-size:.74rem;white-space:nowrap}
  dialog{border:0;padding:.9rem;border-radius:1.6rem;width:min(34rem,94vw);margin:12dvh auto auto;background:var(--surface);color:var(--on-surface);box-shadow:var(--m3e-elevation-3)}
  dialog div{max-height:58dvh;overflow:auto}
  header{padding-bottom:.6rem}
  input{min-width:0;flex:1;background:var(--surface-container);border-radius:1.2rem;padding:.75rem}
  div button{width:100%;overflow-wrap:anywhere}
  button:hover{background:var(--primary-container);color:var(--on-primary-container)}
</style>
