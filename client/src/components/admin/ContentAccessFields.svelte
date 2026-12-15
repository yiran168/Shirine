<script lang="ts">
  import { accessPasswordLimit, hasAccessPassword } from "../../../../shared/content-access";

  let {
    kind, savedPassword, mode = $bindable(), points = $bindable(), extraPassword = $bindable(),
    password = $bindable(), hint = $bindable(),
  }: {
    kind: "album" | "post";
    savedPassword: boolean;
    mode: string;
    points: number;
    extraPassword: boolean;
    password: string;
    hint: string;
  } = $props();

  const needsAccount = $derived(mode === "login_required" || mode === "points_required");
  const needsPassword = $derived(hasAccessPassword(mode, extraPassword));
</script>

<div class="access-fields">
  <label for={kind + "-access"}>
    {kind === "post" ? "阅读权限级别" : "相册权限类型"}
    <select id={kind + "-access"} bind:value={mode}>
      <option value="public">完全公开</option>
      <option value="login_required">登录可见</option>
      <option value="points_required">积分解锁</option>
      <option value="password">仅密码保护</option>
    </select>
  </label>
  {#if mode === "points_required"}
    <label for={kind + "-points"}>
      所需解锁积分
      <input id={kind + "-points"} type="number" bind:value={points} min="0" step="1" />
    </label>
  {/if}
  {#if needsAccount}
    <label class="extra">
      <input id={kind + "-add-password"} type="checkbox" bind:checked={extraPassword} />
      同时要求访问密码
    </label>
  {/if}
  {#if needsPassword}
    <label for={kind + "-password"}>
      {kind === "post" ? "文章访问密码" : "相册访问密码"}
      <input id={kind + "-password"} type="password" autocomplete="new-password"
        maxlength={accessPasswordLimit} bind:value={password}
        placeholder={savedPassword ? "留空沿用原密码" : "设置访问密码"} />
    </label>
    <label for={kind + "-password-hint"}>
      密码提示
      <input id={kind + "-password-hint"} type="text" bind:value={hint} placeholder="例如：某次旅行的地点" />
    </label>
  {:else if savedPassword}
    <p class="warning" role="status">保存后将取消原有的密码保护并清除提示。</p>
  {/if}
  {#if mode === "points_required"}
    <p>{points === 0 ? "设为 0 时，读者登录后可免费解锁。" : "同一账号只需支付一次积分。"}{needsPassword ? "密码验证过期或密码变更后，只需重新输入密码。" : ""}</p>
  {/if}
</div>

<style>
  .access-fields {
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
  @media (max-width: 639px) {
    .access-fields { grid-template-columns: minmax(0, 1fr); }
    select, input:not([type="checkbox"]) { font-size: 16px; }
  }
</style>
