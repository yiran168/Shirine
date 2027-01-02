<script module lang="ts">
  import {adminPanel} from "@utils/admin-panel.svelte";
  const searchPanel=adminPanel("QuickFindDialog",()=>import("./QuickFindDialog.svelte"));
</script>
<script lang="ts">
  import {onMount} from "svelte";
  import {normalizePermissionLang} from "@i18n/permission";
  import type {AdminTab} from "./admin-tabs";
  import {workspace} from "./workspace-context";
  type Hit={kind:string;id:number;title:string;target:string};
  let {lang,editor,manager,select,open}:{
    lang:string;editor:boolean;manager:boolean;select:(tab:AdminTab)=>void;open:(hit:Hit)=>void
  }=$props();
  const {request}=workspace();
  const t=$derived({
    zh_CN:["全局搜索","搜索栏目、文章、评论或用户","关闭","未找到结果","无法加载","待复查"],
    zh_TW:["全域搜尋","搜尋欄目、文章、評論或使用者","關閉","沒有結果","載入失敗","待複查"],
    en:["Search","Find panels, content, comments or users","Close","No results","Search failed","Reviews due"],
    ja:["検索","メニュー、記事、コメント、ユーザーを検索","閉じる","該当なし","読込エラー","要確認"]
  }[normalizePermissionLang(lang)]);
  let shown=$state(false),due=$state(0);
  function show(){
    if(!document.querySelector("dialog[open],.admin-workspace[inert]"))shown=true;
  }
  onMount(()=>{
    function keys(e:KeyboardEvent){
      if(!e.repeat&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"&&!document.querySelector("dialog[open],.admin-workspace[inert]")){
        e.preventDefault();show();
      }
    }
    async function check(){if(editor&&!document.hidden){const r=await request("/admin/ops/due");if(r.success)due=r.count||0}}
    void check();
    window.addEventListener("focus",check);
    window.addEventListener("shirine:due",check);
    window.addEventListener("keydown",keys);
    return ()=>{window.removeEventListener("focus",check);window.removeEventListener("shirine:due",check);window.removeEventListener("keydown",keys)};
  });
</script>
<button class="find m3-state-layer" onclick={show} aria-keyshortcuts="Control+k Meta+k">
  <svg width="19" height="19" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
  {t[0]} <kbd>Ctrl K</kbd>
</button>
{#if due}<button class="find m3-state-layer" onclick={()=>open({kind:"due",id:0,title:"",target:""})}>{t[5]} · {due}</button>{/if}
{#if shown}
  {#await searchPanel.open()}
    <progress aria-label={t[0]}></progress>
  {:then module}
    <module.default {lang} {editor} {manager} {select} {open} {t} close={()=>shown=false}/>
  {:catch}
    <button class="find" onclick={()=>searchPanel.retry()}>{t[4]} ↻</button>
    <button class="find" onclick={()=>shown=false}>{t[2]}</button>
  {/await}
{/if}
<style>
  .find{display:flex;align-items:center;gap:.6rem;padding:.65rem .9rem;min-height:44px;text-align:start;border-radius:1rem;
    font-size:.85rem;background:var(--surface-container);color:var(--on-surface);white-space:nowrap}
  kbd{color:var(--primary);font-size:.74rem;margin-inline-start:auto}
  .find:hover{background:var(--primary-container);color:var(--on-primary-container)}
  @media(max-width:48rem){kbd{display:none}}
</style>
