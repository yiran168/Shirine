<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { validSize, type Size } from "@utils/writing-table";
  let { lang, choose, close }: { lang:string; choose:(size: Size)=>void; close:()=>void } = $props();
  const at = $derived(getAdminText(lang));
  const t = $derived(at.composer);
  let rows = $state(3), columns = $state(3);
  let grid: HTMLDivElement;
  let pointer: number | null = null;
  function update(e:PointerEvent) {
    const rect = grid.getBoundingClientRect();
    columns = Math.min(8,Math.max(1,Math.floor((e.clientX-rect.left)*8/rect.width)+1));
    rows = Math.min(8,Math.max(2,Math.floor((e.clientY-rect.top)*8/rect.height)+1));
  }
  function start(e:PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    pointer = e.pointerId;
    grid.setPointerCapture(pointer);
    update(e);
  }
  function insert() {
    if (validSize(rows,columns)) choose({rows,columns});
  }
  function finish(e:PointerEvent) {
    if (pointer!==e.pointerId) return;
    pointer = null;
    const rect = grid.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) return;
    update(e);
    insert();
  }
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="choose-grid" closedby="any"
  oncancel={e => {e.preventDefault(); close();}} data-table-size>
  <form onsubmit={e => {e.preventDefault(); insert();}}>
    <header><h3 id="choose-grid">{t.gridInsert}</h3><output>{rows || "–"} × {columns || "–"}</output></header>
    <p>{t.gridHelp}</p>
    <div class="matrix" bind:this={grid} role="presentation" aria-hidden="true"
      onpointerdown={start} onpointermove={e => { if (e.pointerId === pointer || (pointer === null && e.pointerType === "mouse")) update(e); }}
      onpointerup={finish} onpointercancel={() => pointer=null} onlostpointercapture={() => pointer=null}>
      {#each Array(64) as _,i}
        <i class:chosen={Math.floor(i/8)+1 <= rows && i%8 < columns}></i>
      {/each}
    </div>
    <div class="fields">
      <label>{t.tableRows}<input type="number" bind:value={rows} min="2" max="30" step="1" required/></label>
      <label>{t.tableColumns}<input type="number" bind:value={columns} min="1" max="12" step="1" required/></label>
    </div>
    <footer>
      <button type="button" class="m3-state-layer" data-dialog-close onclick={close}>{at.cancel}</button>
      <button type="submit" class="m3-state-layer" disabled={!validSize(rows,columns)}>{t.gridInsert}</button>
    </footer>
  </form>
</dialog>

<style>
  dialog { width: min(94vw,24rem); max-height: 90dvh; margin: auto; background: var(--surface); color: var(--on-surface); border-radius: 1.6rem; padding: 1.25rem; overscroll-behavior: contain; }
  dialog::backdrop { background: rgb(0 0 0 / .34); }
  form { display: grid; gap: .8rem; font-size: .85rem; }
  header,footer,.fields { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
  h3 { font-size: 1.1rem; font-weight: 650; }
  p,label { color: var(--on-surface-variant); }
  output { font-weight: 600; color: var(--primary); font-variant-numeric: tabular-nums; }
  .matrix { display:grid; grid-template-columns:repeat(8,minmax(0,1fr)); touch-action: none; user-select:none; cursor:crosshair; }
  i { border:1px solid var(--outline-variant); background:var(--surface-container); height:clamp(18px,3.7dvh,34px); border-radius:.38rem; margin:2px; }
  i.chosen { border-color:var(--primary); background:var(--primary-container); }
  label { flex: 1; min-width:0; }
  input { display:block; margin-top:.25rem; min-height:44px; padding:.5rem; width:100%; border-radius:.75rem; background:var(--surface-container); font-size:1rem; }
  footer { justify-content:flex-end; }
  button { padding-inline:1.1rem; min-height:44px; border-radius:2rem; color:var(--primary); }
  button[type="submit"] { background:var(--primary); color:var(--on-primary); }
  button:disabled { opacity:.5; }
</style>
