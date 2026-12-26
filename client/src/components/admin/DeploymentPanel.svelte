<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { deployText } from "@i18n/deployment";
  import { releaseInfo, releaseHeader, type SiteDeployment, type ReleaseInfo } from "../../../../shared/deployment";

  let { lang }: { lang: string } = $props();
  const tr = $derived(deployText(lang));
  let busy = $state(false), failed = $state(false);
  let snapshot = $state.raw<SiteDeployment & { pages: ReleaseInfo }>();
  let controller: AbortController | undefined;
  const locale = $derived(lang.replace("_","-"));
  const date = (value: number | null) => value ? new Date(value).toLocaleString(locale) : tr.unknown;
  const size = (value: number | null) => value === null ? tr.unknown : (value/1048576).toLocaleString(locale,{maximumFractionDigits:2}) + " MiB";
  async function load() {
    if (busy) return;
    busy = true;
    failed = false;
    controller = new AbortController();
    try {
      const response = await fetch("/api/admin/deployment",{
        signal:controller.signal,cache:"no-store",headers:{"X-Shirine-Session":"cookie"},
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (!body?.success || !body.data?.server) throw new Error();
      snapshot = {...body.data,pages:releaseInfo(response.headers.get(releaseHeader))};
    } catch {
      failed = true;
    } finally { busy = false; }
  }
  onMount(() => { void load(); });
  onDestroy(() => controller?.abort());
</script>

<div class="inner" aria-busy={busy}>
  <div class="between">
    <div aria-live="polite">
      {#if busy}<p>{tr.loading}</p>
      {:else if failed}<p role="alert">{tr.unavailable}</p>
      {:else if snapshot}
        {@const known = snapshot.pages.commit && snapshot.server.commit}
        {@const same = snapshot.pages.commit === snapshot.server.commit}
        <strong class:warning={known && !same}>{!known ? tr.partial : same ? tr.matched : tr.mismatch}</strong>
        <p>{tr.checked} · {date(snapshot.checkedAt)}</p>
      {/if}
    </div>
    <button class="refresh m3-state-layer" type="button" disabled={busy} onclick={load}>{tr.refresh}</button>
  </div>
  {#if snapshot && !failed && !busy}
    <div class="columns">
      {#each [snapshot.pages,snapshot.server] as build,i}
        <div class="card">
          <h3>{i ? tr.api : tr.pages} <code>{build.commit?.slice(0,10) ?? tr.unknown}</code></h3>
          <dl>
            <div><dt>{tr.date}</dt><dd>{date(build.builtAt)}</dd></div>
            <div><dt>{tr.bundle}</dt><dd>{size(build.workerBytes)}</dd></div>
            {#if i === 0}
              <div><dt>{tr.files}</dt><dd>{build.staticFiles?.toLocaleString(locale) ?? tr.unknown}</dd></div>
              <div><dt>{tr.largest}</dt><dd>{size(build.largestBytes)}</dd></div>
            {/if}
          </dl>
        </div>
      {/each}
    </div>
    <dl class="checks">
      {#each ["database","r2","s3"] as key}
        {@const status = snapshot[key as "database"|"r2"|"s3"]}
        <div>
          <dt>{key === "database" ? tr.schema : key === "r2" ? tr.r2 : tr.s3}
            {#if key === snapshot.defaultProvider}<small>{tr.channel}</small>{/if}
            {#if key === "s3" && snapshot.enabled !== null}<small>{tr.enabled} {snapshot.enabled}</small>{/if}
          </dt>
          <dd class:warning={status === "failed"}>{tr[status]}</dd>
        </div>
      {/each}
    </dl>
    <p>{tr.hint}</p>
  {/if}
</div>

<style>
   .between,h3,dl div { display:flex; align-items:center; gap:.55rem; }
  code { color:var(--primary); }
  .inner { padding:.25rem 1.25rem 1.1rem; }
  .between,h3,dl div { justify-content:space-between; flex-wrap:wrap; }
  .refresh { min-height:42px; border-radius:1rem; padding:.5rem .95rem; background:var(--primary-container); color:var(--on-primary-container); font-weight:650; }
  .columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.85rem; margin-top:1rem; }
  .card { padding:1rem; background:var(--surface-container); border-radius:1.1rem; }
  p,dt,.refresh,dd { font-size:.84rem; }
  dt,p { color:var(--on-surface-variant); }
  small { margin-inline-start:.5rem; font-size:.78rem; color:var(--primary); }
  h3 { font-weight:660; margin-bottom:.6rem; }
  dl div { padding-block:.32rem; }
  .checks { margin:.7rem 0; }
  .checks div + div { border-top:1px solid var(--outline-variant); }
  .warning { color:var(--error); }
  @container(max-width:43rem) { .columns { grid-template-columns:1fr; } .inner { padding-inline:1rem; } }
</style>
