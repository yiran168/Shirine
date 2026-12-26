<script lang="ts">
  import { getDiscussionText } from "@i18n/discussion";
  import { commentToolsText } from "@i18n/commentTools";

  let {language,target,comment,name,busy,manage,act}:{
    language:string; target:string; name:string; busy:boolean; manage:boolean;
    comment:{ id:number; pinned:boolean; memberId?:number; mutedUntil?:number; role:string;
      replyCount?:number; answered?:number; handled?:number; content:string; mine?:boolean };
    act:(id:number, path:string, method:"POST"|"PUT"|"DELETE", body?:object)=>void;
  }=$props();
  let days=$state(7);
  const t=$derived(commentToolsText(language));
  const discussion=$derived(getDiscussionText(language));
  function mute() {
    if (!comment.memberId) return;
    if (!comment.mutedUntil && !confirm(t.confirmMute+"\n"+name+" · "+days+(days===1?t.day:t.days))) return;
    act(comment.id,"/mutes/"+comment.memberId,"PUT",{days:comment.mutedUntil?0:days});
  }
  function remove() {
    if (!confirm(name+" · #"+comment.id+"\n"+comment.content.slice(0,100)+"\n\n"+
      t.replies+" · "+(comment.replyCount ?? 0)+"\n"+discussion.confirmRemove)) return;
    act(comment.id,"/"+comment.id,"DELETE");
  }
</script>

<div class="moderation" role="group" aria-label={t.tools}>
  <a class="m3-state-layer" href={"/admin/?lang="+encodeURIComponent(language)+"#comment-"+target+"-"+comment.id}
     target="_blank" rel="noopener noreferrer" data-no-swup>
    {t.open}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6m0-6L9 15M9 5H5v14h14v-4"/></svg>
  </a>
  {#if manage && comment.replyCount!==undefined}
    <button type="button" class="m3-state-layer" disabled={busy} onclick={()=>act(comment.id,"/"+comment.id,"PUT",{pinned:!comment.pinned})}>
      {comment.pinned?t.unpin:t.pin}
    </button>
    {#if comment.handled || (!comment.answered && ["user","guest"].includes(comment.role))}
      <button type="button" class="m3-state-layer" disabled={busy}
        onclick={()=>act(comment.id,"/batch","POST",{action:comment.handled?"reopen":"handled",ids:[comment.id]})}>
        {comment.handled?t.reopen:t.resolve}
      </button>
    {/if}
    {#if comment.memberId && !comment.mine}
      <span>
        {#if !comment.mutedUntil}
          <select aria-label={t.mute} bind:value={days} disabled={busy}>
            {#each [1,7,30] as n}<option value={n}>{n}{n===1?t.day:t.days}</option>{/each}
          </select>
        {/if}
        <button type="button" class="m3-state-layer" disabled={busy} onclick={mute}>
          {comment.mutedUntil?t.unmute:t.mute}
        </button>
      </span>
    {/if}
    <button type="button" class="m3-state-layer danger" disabled={busy} onclick={remove}>{discussion.remove}</button>
  {/if}
</div>

<style>
  .moderation, span, button, a { display:flex; align-items:center; gap:.28rem; }
  .moderation { flex-wrap:wrap; margin-block:.4rem; padding:.35rem; border-radius:1rem; background:var(--surface-container); color:var(--on-surface); font-size:.84rem; }
  button, a, select { min-height:2.4rem; padding:.35rem .65rem; border-radius:.9rem; }
  select { background:var(--surface-container-high); color:inherit; }
  a { color:var(--primary); }
  button:disabled { opacity:.55; }
  .danger { color:var(--error); }
  @media (pointer:coarse) { button,a,select { min-height:2.75rem; } }
</style>
