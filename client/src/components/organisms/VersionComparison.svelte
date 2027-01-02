<script lang="ts">
  import {tools} from "@services/reader-tools";
  import {getCurrentLang} from "@i18n/current-language";
  import {normalizePermissionLang} from "@i18n/permission";
  import {onDestroy} from "svelte";
  let {id}:{id:number}=$props();
  const t={
    zh_CN:["跨设备版本对比","保存当前公开版本","查看变更","删除记录","未保存版本","版本一致","已保存到账号，最多 100 篇。仅保留公开文字。","读取失败","保存将替换上次记录，继续吗？"],
    zh_TW:["跨裝置版本對比","儲存目前公開版本","查看變更","刪除紀錄","未儲存版本","版本一致","已存至帳號，最多 100 篇，僅保留公開文字。","讀取失敗","要替換上次紀錄嗎？"],
    en:["Compare across devices","Save current public version","Compare","Remove","No saved version","No changes","Public text saved to your account, up to 100 posts.","Unavailable","Replace the previous version?"],
    ja:["端末間の比較","公開版を保存","差分","削除","保存なし","変更なし","公開文をアカウントに保存しました。上限100件。","読込エラー","以前の記録を上書きしますか？"]
  }[normalizePermissionLang(getCurrentLang())];
  let status=$state(""), busy=$state(false),active=true;
  let rows=$state.raw<{value:string;mark:string}[]>([]);
  onDestroy(()=>{active=false});
  async function run(action:string){
    if(busy||action==="save"&&!confirm(t[8]))return;
    busy=true;rows=[];status="";
    try {
      const r=await tools("compare/"+id,{action});
      if(!active)return;
      if(!r.success)throw Error(r.error||t[7]);
      if(action!=="compare"){status=action==="save"?t[6]:t[4];return}
      const {previous,current,saved}=r.data;
      if(previous===null||previous===current){status=previous===null?t[4]:t[5];return}
      const {diffComm}=await import("node-diff3");
      if(!active)return;
      const a:string[]=previous.split("\n"),b:string[]=current.split("\n");
      // Bound quadratic work on repeated lines. Retain both complete texts on large comparisons.
      const chunks=a.length*b.length>1200000?[{buffer1:a,buffer2:b,common:undefined}]:diffComm(a,b);
      rows=chunks.flatMap(x=>x.common?[{value:x.common.join("\n"),mark:" "}]:
        [{value:x.buffer1.join("\n"),mark:"−"},{value:x.buffer2.join("\n"),mark:"+"}].filter(r=>r.value));
      status=new Date(saved*1000).toLocaleString();
    }catch(e){status=e instanceof Error?e.message:t[7]}finally{busy=false}
  }
</script>
<details><summary>{t[0]}</summary>
<div class="actions">{#each ["save","compare","forget"] as a,i}<button disabled={busy} onclick={()=>run(a)}>{t[i+1]}</button>{/each}</div>
{#if busy}<progress aria-label={t[0]}></progress>{/if}
<small role="status">{status}</small>
{#each rows as row}<div class="delta" class:added={row.mark==="+"} class:removed={row.mark==="−"}>{row.mark} {row.value}</div>{/each}
</details>
<style>
  summary{cursor:pointer;padding:.65rem 0} .actions{display:flex;flex-wrap:wrap;gap:.45rem}
  button{border-radius:1rem;background:var(--surface-container-high);color:var(--primary);padding:.65rem .9rem}
  .delta{white-space:pre-wrap;overflow-wrap:anywhere;padding:.65rem}
  .added{background:var(--primary-container);color:var(--on-primary-container)}
  .removed{background:var(--error-container);color:var(--on-error-container);text-decoration:line-through}
</style>