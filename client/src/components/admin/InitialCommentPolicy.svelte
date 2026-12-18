<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  let { value = $bindable("public"), lang = "zh_CN" }: { value?: string; lang?: string } = $props();
  const tr = $derived(getAdminText(lang).inbox);
</script>

<label>
  {tr.permissions}
  <select bind:value>
    <option value="public">{tr.public}</option>
    <option value="login_required">{tr.login_required}</option>
    <option value="off">{tr.off}</option>
  </select>
</label>

<style>
  label { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; font-size: .85rem; }
  select { background: var(--surface-container); color: var(--on-surface); padding: .6rem; border-radius: 12px; }
</style>
