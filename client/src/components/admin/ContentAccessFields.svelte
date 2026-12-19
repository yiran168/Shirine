<script lang="ts">
  import { accessPasswordLimit, hasAccessPassword } from "../../../../shared/content-access";
  import { getContentText } from "@i18n/adminContent";
  import { getPermissionText } from "@i18n/permission";

  let {
    kind, lang, savedPassword, mode = $bindable(), points = $bindable(), extraPassword = $bindable(),
    password = $bindable(), hint = $bindable(),
  }: {
    kind: "album" | "post";
    lang: string;
    savedPassword: boolean;
    mode: string;
    points: number;
    extraPassword: boolean;
    password: string;
    hint: string;
  } = $props();

  const text = $derived(getContentText(lang));
  const needsAccount = $derived(mode === "login_required" || mode === "points_required");
  const needsPassword = $derived(hasAccessPassword(mode, extraPassword));
</script>

<div class="access-fields">
  <label for={kind + "-access"}>
    {kind === "post" ? text.postAccess : text.albumAccess}
    <select id={kind + "-access"} bind:value={mode}>
      <option value="public">{text.open}</option>
      <option value="login_required">{getPermissionText(lang).loginRequiredBadge}</option>
      <option value="points_required">{text.paid}</option>
      <option value="password">{text.passwordOnly}</option>
    </select>
  </label>
  {#if mode === "points_required"}
    <label for={kind + "-points"}>
      {text.cost}
      <input id={kind + "-points"} type="number" bind:value={points} min="0" step="1" />
    </label>
  {/if}
  {#if needsAccount}
    <label class="extra">
      <input id={kind + "-add-password"} type="checkbox" bind:checked={extraPassword} />
      {text.alsoPassword}
    </label>
  {/if}
  {#if needsPassword}
    <label for={kind + "-password"}>
      {kind === "post" ? text.postPassword : text.albumPassword}
      <input id={kind + "-password"} type="password" autocomplete="new-password"
        maxlength={accessPasswordLimit} bind:value={password}
        placeholder={savedPassword ? text.keepPassword : text.newPassword} />
    </label>
    <label for={kind + "-password-hint"}>
      {text.hint}
      <input id={kind + "-password-hint"} type="text" bind:value={hint} placeholder={text.hintExample} />
    </label>
  {:else if savedPassword}
    <p class="warning" role="status">{text.clearPassword}</p>
  {/if}
  {#if mode === "points_required"}
    <p>{points === 0 ? text.free : text.once}{#if needsPassword} {text.paidAgain}{/if}</p>
  {/if}
</div>

<style>
  .access-fields {
    container-type: inline-size;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: .75rem 1rem;
    font-size: .85rem;
  }
  label { display: grid; gap: .375rem; min-width: 0; font-weight: 600; }
  select, input:not([type="checkbox"]) {
    width: 100%; min-width: 0; min-height: 44px; padding: .5rem .8rem;
    color: var(--on-surface); background: var(--surface-container-low);
    border: 1px solid var(--outline-variant); border-radius: 12px; font-weight: 400;
  }
  input:focus-visible, select:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  label.extra { grid-column: 1 / -1; display: flex; align-items: center; gap: .5rem; min-height: 44px; cursor: pointer; }
  input[type="checkbox"] { accent-color: var(--primary); width: 1rem; height: 1rem; }
  p { grid-column: 1 / -1; font-size: .8rem; color: var(--on-surface-variant); }
  p.warning { color: var(--error); }
  @container (max-width: 26rem) {
    label { grid-column: 1 / -1; }
  }
  @media (max-width: 639px) {
    .access-fields { grid-template-columns: minmax(0, 1fr); }
    select, input:not([type="checkbox"]) { font-size: 16px; }
  }
</style>
