<script lang="ts">
  import { onMount } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getPermissionText } from "@i18n/permission";
  import { getContentText } from "@i18n/adminContent";
  import { changedLines } from "@utils/editor-tools";
  import { postFormFrom, reviewAccess, reviewDetails, widensAudience, type PostForm } from "@utils/post-review";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { workspace } from "./workspace-context";

  let { lang, form, token, onclose, onpublish, compareOnly=false }: {
    compareOnly?: boolean;
    lang: string; form: PostForm; token: string; onclose: () => void; onpublish: () => void;
  } = $props();
  const { writing: api } = workspace();
  const abort = new AbortController();
  const ui = $derived(getAdminText(lang));
  const t = $derived(ui.composer);
  const copy = $derived(getContentText(lang));
  let before = $state.raw<PostForm>();
  let busy = $state(false);
  let error = $state("");
  let stale = $state(false);
  let accepted = $state(false);
  const caution = $derived(before && widensAudience(before, form));
  const diff = $derived(before ? changedLines(before.content, form.content) : []);
  function access(post: PostForm) {
    const value = reviewAccess(post);
    const gates = [];
    if (value.points !== null) gates.push(copy.cost + " · " + value.points);
    else if (value.login) gates.push(getPermissionText(lang).loginRequiredBadge);
    if (value.password) gates.push(copy.postPassword);
    return gates.join(" + ") || copy.open;
  }
  function fields(post: PostForm) {
    const data = reviewDetails(post);
    return [
      [t.title, data.title], [t.slug, data.slug || before?.slug || ""],
      [t.description, data.description], [t.coverTitle, data.image], [t.focus, post.coverFocus || t.focusDefault],
      [t.category, data.category], [t.tags, data.tags], [t.pin, data.pinned ? t.showYes : t.showNo],
      [copy.postAccess, access(post)], [copy.hint, data.hint], [t.visibility, data.hide ? t.showYes : t.showNo],
      [t.changePass, data.passwordChanged ? t.showYes : t.showNo],
      [t.status, post.draft ? ui.draft : ui.inbox.published],
    ];
  }
  const changes = $derived.by(() => {
    if (!before) return [];
    const current = fields(form);
    return fields(before).flatMap(([label, value], i) => value === current[i][1] ? [] :
      [{ label, values: [value, current[i][1]], cover: i === 3 }]);
  });

  async function load() {
    if (busy) return;
    busy = true;
    accepted = false;
    error = "";
    const result = await api.document({ kind: "post", id: form.id }, abort.signal);
    if (abort.signal.aborted) return;
    if (!result.ok) error = result.reason === "unavailable" ? copy.readFailure : copy[result.reason];
    else if (result.data.kind !== "post") error = copy.readFailure;
    else {
      before = postFormFrom(result.data);
      stale = result.data.draft || !token || token !== result.data.editToken;
    }
    busy = false;
  }
  onMount(() => { void load(); return () => abort.abort(); });
</script>

<dialog use:showModalDialog out:dialogExit data-publish-review aria-labelledby="publish-review-title"
  oncancel={event => { event.preventDefault(); onclose(); }}>
  <header>
    <h2 id="publish-review-title">{t.reviewChanges}</h2>
    <button type="button" data-dialog-close class="m3-state-layer" onclick={onclose}>{ui.writing.close}</button>
  </header>
  <section>
    {#if busy}<p role="status">{t.reviewChanges}…</p>
    {:else if error}<p role="alert">{error}</p><button type="button" onclick={load}>{ui.writing.retry}</button>
    {:else if before}
      {#if stale}<p role="alert">{t.staleLive}</p>{/if}
      {#if form.draft}<p role="alert">{t.hidePost}</p>{/if}
      {#if caution}<p role="alert">{t.privacyAlert}</p>{/if}
      {#if !diff.length && !changes.length}<p>{ui.writing.same}</p>{/if}
      {#each changes as item}
        <h3>{item.label}</h3>
        <div class="pair">
          {#each item.values as value, i}
            <div class="side"><small>{i ? ui.writing.current : t.live}</small>
              {#if item.cover && value && /^(?:https:\/\/|\/(?!\/))/.test(value)}
                <img src={value} alt={t.coverTitle} referrerpolicy="no-referrer" />
              {/if}
              <p>{value || "—"}</p>
            </div>
          {/each}
        </div>
      {/each}
      {#each diff as change}
        <div class="pair">
          {#each [change.removed, change.added] as lines, index}
            <div class="side"><small>{index ? ui.writing.current : t.live} · ¶ {index ? change.right : change.left}</small>
              <pre>{lines.length ? lines.join("\n") || "↵" : "—"}</pre>
            </div>
          {/each}
        </div>
      {/each}
    {/if}
  </section>
  <footer>
    {#if !compareOnly && caution && !stale}
      <label><input type="checkbox" bind:checked={accepted} />{t.acknowledge}</label>
    {/if}
    <button type="button" class="m3-state-layer" onclick={onclose}>{t.keepWorking}</button>
    {#if !compareOnly}<button type="button" class="m3-state-layer confirm" class:withdraw={form.draft} data-confirm-publish
      disabled={busy || !before || stale || !!error || (caution && !accepted)} onclick={onpublish}>
      {form.draft ? t.unpublish : t.updateLive}
    </button>{/if}
  </footer>
</dialog>

<style>
  dialog { position: fixed; margin: auto; width: min(94vw,55rem); max-height: 90dvh; padding: 0; border: 0; border-radius: 1.5rem; color: var(--on-surface); background: var(--surface); display: flex; flex-direction: column; overflow: hidden; font-size: .89rem; }
  dialog::backdrop { background: rgb(0 0 0 / .4); }
  header, footer, label { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  header, footer { padding: .65rem 1.15rem; background: var(--surface-container-low); justify-content: space-between; }
  footer { justify-content: flex-end; }
  label { margin-inline-end: auto; cursor: pointer; min-height: 42px; }
  input { width: 1.18rem; height: 1.18rem; accent-color: var(--primary); }
  h2 { font-size: 1.12rem; font-weight: 650; }
  h3 { font-weight: 650; margin: .65rem 0 .4rem; }
  button { padding: .6rem 1rem; border-radius: 2rem; min-height: 44px; cursor: pointer; font-weight: 550; }
  button:disabled { opacity: .5; cursor: default; }
  .confirm { background: var(--primary); color: var(--on-primary); }
  .withdraw { background: var(--error); color: var(--on-error); }
  section { overflow-y: auto; overscroll-behavior: contain; padding: .9rem 1.25rem; }
  .pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .55rem; margin-bottom: .8rem; }
  .side { min-width: 0; padding: .85rem; border-radius: 1rem; background: var(--surface-container); }
  .side + .side { background: color-mix(in srgb, var(--primary) 9%, var(--surface)); }
  .side + .side small { color: var(--primary); }
  pre, p { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; margin: 0; }
  small { display: block; font-weight: 600; margin-bottom: .4rem; color: var(--on-surface-variant); }
  [role="alert"] { color: var(--error); padding-block: .45rem; }
  img { width: 100%; max-height: 8rem; border-radius: .65rem; object-fit: contain; margin-block: .35rem; }
  @media (max-width: 620px) {
    .pair { grid-template-columns: minmax(0,1fr); }
    header, footer, section { padding: .65rem .8rem; }
    button { padding-inline: .75rem; }
  }
</style>
