<script lang="ts">
  import { sourceText } from "@i18n/assistantSources";
  import { cleanNote, publicReference, sourceLimit, sourceTitleLimit, sourceExcerptLimit,
    type WritingSource } from "../../../../shared/writing-sources";

  let { lang, sources = $bindable(), loading, onchange }: {
    lang: string; sources: WritingSource[]; loading: boolean; onchange: () => void;
  } = $props();
  const tr = $derived(sourceText(lang));

  function add() {
    if (loading || sources.length >= sourceLimit) return;
    sources = [...sources, {title:"",excerpt:"",url:""}];
    onchange();
  }
</script>

<details data-writing-sources>
  <summary>{tr.heading} · {sources.length} / {sourceLimit}</summary>
  <p>{tr.privacy}</p>
  {#each sources as source,index}
    <fieldset disabled={loading} oninput={onchange}>
      <legend>{tr.heading} {index + 1}</legend>
      <label>{tr.title}
        <input required maxlength={sourceTitleLimit} bind:value={source.title} />
      </label>
      <label>{tr.link}
        <input type="url" maxlength="1024" autocomplete="off" placeholder="https://" bind:value={source.url} />
      </label>
      <label>{tr.excerpt} · {source.excerpt.length}/{sourceExcerptLimit}
        <textarea required rows="4" maxlength={sourceExcerptLimit} bind:value={source.excerpt}></textarea>
      </label>
      {#if publicReference(source.url) === null}
        <p role="alert">{tr.badLink}</p>
      {:else if (source.title || source.excerpt) && !cleanNote(source)}
        <p role="status">{tr.invalid}</p>
      {/if}
      <button type="button" class="m3-state-layer" onclick={() => { sources = sources.filter((_,i) => i !== index); onchange(); }}>
        {tr.remove}
      </button>
    </fieldset>
  {/each}
  {#if sources.length < sourceLimit}
    <button type="button" class="add m3-state-layer" disabled={loading} onclick={add}>
      <span aria-hidden="true">＋</span> {tr.add}
    </button>
  {/if}
</details>

<style>
  summary { cursor:pointer; }
  p { color:var(--on-surface-variant); margin:.45rem 0; line-height:1.55; overflow-wrap:anywhere; font-size:.82rem; }
  fieldset { min-width:0; padding:.7rem; margin:.85rem 0; border:1px solid var(--outline-variant); border-radius:1rem; }
  legend { color:var(--primary); font-weight:660; padding-inline:.25rem; }
  label { display:block; margin-bottom:.6rem; }
  input,textarea,button { border:1px solid var(--outline-variant); color:inherit; border-radius:.75rem; padding:.6rem .7rem; min-width:0; }
  input,textarea { display:block; width:100%; background:var(--surface-container-low); margin-top:.25rem; }
  textarea { line-height:1.65; resize:vertical; }
  [role=alert] { color:var(--error); }
  button { min-height:42px; }
  .add { color:var(--primary); font-weight:600; }
  @media(max-width:36rem) { input,textarea { font-size:16px; } }
</style>
