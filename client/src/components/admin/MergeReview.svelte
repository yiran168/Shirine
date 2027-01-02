<script lang="ts">
  import { showModalDialog } from "@utils/modal-dialog";
  import {normalizePermissionLang} from "@i18n/permission";
  import type { DocumentMerge } from "@utils/merge-writing";
  let {plan,local,lang,apply,cancel}:{plan:DocumentMerge;local:Record<string,unknown>;lang:string;apply:(data:Record<string,unknown>)=>void;cancel:()=>void}=$props();
  let chosen=$state<Record<string,"ours"|"theirs">>({});
  const t=$derived({
    zh_CN:["合并其他窗口的修改","无冲突的段落已合并，请逐项选择冲突内容。应用后仍需检查权限并手动保存。","此窗口","服务器新版","取消","合并到编辑器","合并结果"],
    zh_TW:["合併其他視窗的修改","已合併無衝突段落。請逐項選擇衝突內容，套用後核對權限並手動儲存。","此視窗","伺服器新版","取消","套用到編輯器","合併結果"],
    en:["Merge edits","Independent edits merged. Resolve conflicts, check access and save manually.","This window","Latest version","Cancel","Apply to editor","Result"],
    ja:["変更を統合","競合部分を選び、権限を確認してから保存してください。","この画面","最新版","キャンセル","適用","統合結果"]
  }[normalizePermissionLang(lang)]);
  const ready=$derived(plan.conflicts.every(k=>chosen[k])&&plan.sections.every((s,i)=>s.value||chosen["part"+i]));
  const content=$derived(plan.sections.flatMap((s,i)=>s.value||s[chosen["part"+i]]||[]).join("\n"));
  function accept(){
    if(!ready)return;
    const fields={...plan.fields,content};
    for(const k of plan.conflicts)if(chosen[k]==="theirs")Object.assign(fields,{[k]:plan.theirs[k]});
    apply(fields);
  }
</script>
{#snippet choices(key:string,a:string,b:string)}
  <div class="pair">{#each ["ours","theirs"] as side,i}
    <button aria-pressed={chosen[key]===side} onclick={()=>chosen[key]=i?"theirs":"ours"}><strong>{t[i+2]}</strong><pre>{i?b:a}</pre></button>
  {/each}</div>
{/snippet}
<dialog use:showModalDialog aria-label={t[0]} oncancel={cancel}>
  <h2>{t[0]}</h2><p>{t[1]}</p>
  {#each plan.conflicts as field}
    <h3>{field}</h3>{@render choices(field,JSON.stringify(local[field]),JSON.stringify(plan.theirs[field]))}
  {/each}
  {#each plan.sections as section,i}
    {#if !section.value}{@render choices("part"+i,section.ours?.join("\n")||"",section.theirs?.join("\n")||"")}{/if}
  {/each}
  {#if ready}<h3>{t[6]}</h3><pre>{content}</pre>{/if}
  <footer><button onclick={cancel}>{t[4]}</button><button disabled={!ready} onclick={accept}>{t[5]}</button></footer>
</dialog>
<style>
  dialog{width:min(52rem,95vw);max-height:85dvh;background:var(--surface);color:var(--on-surface);margin:auto;padding:1.3rem;border-radius:1.5rem}
  dialog::backdrop{background:#0d21386b}
  h2{font-size:1.3rem;font-weight:750}h3{font-weight:650;margin-block:.85rem}
  p{color:var(--on-surface-variant);margin:.75rem 0}
  button{border-radius:1rem;background:var(--surface-container);padding:.8rem 1rem;min-width:0;color:var(--primary);cursor:pointer;min-height:44px}
  button[aria-pressed=true],footer button:last-child{background:var(--primary);color:var(--on-primary)}
  button:disabled{opacity:.45}
  pre{text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;max-height:17rem;overflow:auto;margin-block:.6rem;font:inherit}
  .pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr));gap:.8rem;margin-block:.7rem}
  footer{display:flex;gap:.8rem;justify-content:flex-end;position:sticky;bottom:0;background:var(--surface);padding-top:.6rem}
</style>