<script lang="ts">
  import {workspace} from "./workspace-context";
  import {onMount} from "svelte";
  import {showModalDialog} from "@utils/modal-dialog";
  import {normalizePermissionLang} from "@i18n/permission";
  let {lang,content,insert,close,media,postId=0}:{lang:string;content:string;insert:(v:string)=>void;close:()=>void;media:()=>void;postId?:number}=$props();
  const {request}=workspace();
  const text=$derived({
    zh_CN:["写作素材","模板","片段","公共内容块","名称","保存素材","插入","编辑","删除","搜索已公开文章","插入文章链接","图片和音频","分享已保存草稿","有效小时","允许查看次数","可选访问码，至少 6 位","生成预览链接","撤销","确认删除？","只保存可以公开的纯文字，修改会同步至引用它的文章。","使用当前正文","仅分享当前已保存版本的文字节选，重新编辑将使链接失效。","已复制","保存前请检查内容中是否包含凭据。"],
    zh_TW:["寫作素材","模板","片段","公共內容塊","名稱","儲存素材","插入","編輯","刪除","搜尋公開文章","插入文章連結","圖片及音訊","分享已存草稿","有效小時","瀏覽次數","選填存取碼，至少 6 位","產生連結","撤銷","確定刪除？","僅儲存可公開的純文字，修改將同步到引用文章。","使用目前正文","僅分享已儲存版本的文字，重新編輯後連結失效。","已複製","儲存前請檢查敏感內容。"],
    en:["Writer’s shelf","Templates","Snippets","Public blocks","Name","Save","Insert","Edit","Remove","Find published posts","Insert link","Images and audio","Share saved draft","Hours","Views","Optional password, 6+ characters","Create link","Revoke","Remove?","Plain public text only. Changes apply to all referencing posts.","Use current text","Plain text from saved draft only. Editing invalidates the link.","Copied","Check for secrets before saving."],
    ja:["執筆素材","テンプレート","断片","共通ブロック","名前","保存","挿入","編集","削除","公開記事を検索","リンク挿入","画像と音声","下書きを共有","時間","回数","任意のパスワード、6文字以上","リンク作成","無効化","削除しますか？","公開可能なテキストのみ。変更は全記事に反映されます。","現在の本文","保存済み本文のみ共有。変更するとリンクは無効になります。","コピー済み","秘密情報を確認してください。"]
  }[normalizePermissionLang(lang)]);
  let data=$state<any>(),kind=$state("template"),name=$state(""),value=$state(""),query=$state(""),updated=$state(0),error=$state(""),busy=$state(false);
  let password=$state(""),hours=$state(24),views=$state(3),link=$state("");
  const base="/admin/library";
  async function load(){
    const r=await request(base+"?q="+encodeURIComponent(query));
    if(!r.success)error=r.error||"×";else data=r.data;
  }
  onMount(()=>{void load()});
  async function mutate(path:string,method:string,body?:object){
    if(busy)return;
    busy=true;error="";
    const r=await request(base+path,{method,body:JSON.stringify(body)});
    if(!r.success)error=r.error||"×";
    else{
      if(path==="/invite"){link=r.token?location.origin+"/review/#"+r.token:"";password="";}
      if(method==="PUT"){value=name="";updated=0}
      await load();
    }
    busy=false;
  }
  function usePost(p:{title:string;slug:string}){insert("["+p.title.replace(/[\\[\]\r\n]/g," ")+"](/posts/"+encodeURIComponent(p.slug).replace(/[()]/g,c=>c==="("?"%28":"%29")+"/)")}
</script>
<dialog use:showModalDialog oncancel={close} aria-label={text[0]}>
  <header><h2>{text[0]}</h2><button onclick={close} aria-label="Close">×</button></header>
  {#if error}<p role="alert">{error}</p>{/if}
  <fieldset disabled={busy}>
    <button onclick={media}>{text[11]}</button>
    <div class="row">
      {#each ["template","snippet","block"] as k,i}
        <button aria-pressed={kind===k} onclick={()=>{kind=k;updated=0;name=value=""}}>{text[i+1]}</button>
      {/each}
    </div>
    {#each (data?.items||[]).filter((it:any)=>it.kind===kind) as item}
      <div class="row"><b>{item.name}</b>
        <button onclick={()=>insert(kind==="block"?"\n\n{{shirine:"+item.id+"}}\n\n":item.value)}>{text[6]}</button>
        {#if kind!=="block"||data?.canShare}
          <button onclick={()=>{name=item.name;value=item.value;updated=item.updated}}>{text[7]}</button>
          <button onclick={()=>confirm(text[18])&&mutate("/"+item.id,"DELETE")}>{text[8]}</button>
        {/if}
      </div>
    {/each}
    {#if kind!=="block"||data?.canShare}
      <input placeholder={text[4]} maxlength="72" bind:value={name}/>
      <textarea rows="5" maxlength={kind==="block"?2000:24000} bind:value={value}></textarea>
      <p>{kind==="block"?text[19]:text[23]}</p>
      {#if kind==="template"}<button onclick={()=>value=content}>{text[20]}</button>{/if}
      <button disabled={!value.trim()||!name.trim()} onclick={()=>mutate("","PUT",{kind,name,value,updated})}>{text[5]}</button>
    {/if}
    <form class="row" onsubmit={e=>{e.preventDefault();void load()}}>
      <input placeholder={text[9]} bind:value={query}/><button>{text[9]}</button>
    </form>
    {#each data?.posts||[] as entry}
      <div class="row"><b>{entry.title}</b><button onclick={()=>usePost(entry)}>{text[10]}</button></div>
    {/each}
    {#if data?.canShare&&postId}
      <details><summary>{text[12]}</summary><p>{text[21]}</p>
        <label>{text[13]}<input type="number" min="1" max="168" bind:value={hours}/></label>
        <label>{text[14]}<input type="number" min="1" max="100" bind:value={views}/></label>
        <input type="password" autocomplete="new-password" placeholder={text[15]} bind:value={password} />
        <button onclick={()=>mutate("/invite","POST",{id:postId,password,views,hours})}>{text[16]}</button>
        {#if link}<input readonly value={link} onclick={e=>e.currentTarget.select()}/>{/if}
        {#each data.shares as share}
          {#if share.post===postId}<div class="row">{new Date(share.expires*1000).toLocaleString()} · {share.remaining}<button onclick={()=>mutate("/invite","POST",{revoke:share.id})}>{text[17]}</button></div>{/if}
        {/each}
      </details>
    {/if}
  </fieldset>
</dialog>
<style>
  dialog{width:min(42rem,94vw);max-height:83dvh;overflow:auto;margin:auto;background:var(--surface);color:var(--on-surface);border-radius:1.5rem;padding:1.1rem;overscroll-behavior:contain}
  dialog::backdrop{background:#13233b66}
  fieldset{border:none;min-width:0}
  header,.row{display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;justify-content:space-between;margin:.5rem 0}
  header{position:sticky;top:0;background:var(--surface);z-index:1}
  h2{font-size:1.15rem;font-weight:700}
  b{flex:1 1 12rem;overflow-wrap:anywhere}
  button,input,textarea,summary{padding:.7rem;border-radius:.85rem;min-height:44px;background:var(--surface-container);color:var(--on-surface);cursor:pointer}
  button{color:var(--primary)}button[aria-pressed=true]{background:var(--primary);color:var(--on-primary)}
  input,textarea{width:100%;margin-block:.35rem;cursor:text;min-width:0}
  p{font-size:.88rem;margin:.45rem 0;color:var(--on-surface-variant)}p[role=alert]{color:var(--error)}
</style>