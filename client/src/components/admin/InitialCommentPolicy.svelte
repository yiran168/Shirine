<script lang="ts">
  let { value = $bindable("public") }: { value?: string } = $props();
</script>

<label>
  评论权限
  <select bind:value>
    <option value="public">所有访客可评论</option>
    <option value="login_required">登录后可评论</option>
    <option value="off">关闭评论</option>
  </select>
</label>

<style>
  label { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; font-size: .85rem; }
  select { background: var(--surface-container); color: var(--on-surface); padding: .6rem; border-radius: 12px; }
</style>
