<script lang="ts">
  import { onMount } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { sourceCaret } from "@utils/writing-position";
  import Icon from "@components/atoms/display/Icon.svelte";
  let {lang,canvas,body,toolbar,action,disabled,enabled}:{
    lang:string;canvas:HTMLElement;body:HTMLElement;toolbar:HTMLElement;
    action:(which:"bold"|"link"|"ai"|"hide")=>void; disabled:boolean; enabled:boolean;
  } = $props();
  const at = $derived(getAdminText(lang));
  let bar: HTMLDivElement;
  let place = $state<{x:number;y:number} | null>(null);
  let composing = false, dragging = false, frame = 0, closed = false;
  let timer:ReturnType<typeof setTimeout> | undefined;
  function measure() {
    frame = 0;
    if (!enabled || disabled || !body?.isConnected || dragging || composing || closed || !bar) { place = null; return; }
    const active = document.activeElement;
    if (active !== body && !body.contains(active) && !bar.contains(active)) { place = null; return; }
    const field = body.getBoundingClientRect();
    const base = canvas.getBoundingClientRect();
    const phone = matchMedia("(pointer:coarse), (max-width: 700px)").matches;
    const viewport = window.visualViewport;
    const top = Math.max(field.top, toolbar.getBoundingClientRect().bottom, viewport?.offsetTop ?? 0);
    const bottom = Math.min(field.bottom, (viewport?.height ?? window.innerHeight)+(viewport?.offsetTop ?? 0));
    let left:number, y1:number, y2:number;
    if (body instanceof HTMLTextAreaElement) {
      const {selectionStart:start,selectionEnd:end}=body;
      if (start===end || !body.value.slice(start,end).trim()) { place=null;return; }
      const point = sourceCaret(body,body.selectionDirection === "backward" ? start : end-1);
      left = point.left;
      y1=point.top;
      y2=point.top+point.height;
    } else {
      const sel = getSelection();
      if (!sel?.rangeCount || sel.isCollapsed || !body.contains(sel.anchorNode) || !body.contains(sel.focusNode) || !sel.toString().trim()) { place = null; return; }
      const rects = sel.getRangeAt(0).getClientRects();
      const line = rects[0];
      if (!line) { place = null; return; }
      left = line.left+Math.min(line.width/2,120);
      y1 = line.top;
      y2 = rects[rects.length-1].bottom;
    }
    if (y2<top || y1>bottom) { place=null;return; }
    const height=bar.offsetHeight, width=bar.offsetWidth;
    const y = phone ? bottom-height-8 : y1-height-8 >= top ? y1-height-8 : y2+8;
    if (y<top || y+height>bottom || (phone && y<y2+55)) { place=null;return; }
    const min = Math.max(field.left,8), max = Math.min(field.right,window.innerWidth-8)-width;
    if (max<min) { place=null;return; }
    const x = Math.min(max,Math.max(min, (phone ? (min+max)/2 : left-width/2)));
    place = { x:x-base.left, y:y-base.top };
  }
  function schedule() {
    if (!frame && !dragging && !composing) frame=requestAnimationFrame(measure);
  }
  function change() {
    closed=false;
    if (!enabled || disabled || composing || dragging) return;
    clearTimeout(timer);
    timer=setTimeout(schedule,body instanceof HTMLTextAreaElement ? 75 : 24);
  }
  function close() { place=null; closed=true; }
  $effect(() => {
    if (!enabled || disabled) close();
    else if (body) change();
  });
  onMount(()=>{
    const scope=new AbortController();
    const signal=scope.signal;
    const options={signal,capture:true,passive:true};
    document.addEventListener("selectionchange",change,{signal});
    body.addEventListener("select",change,{signal});
    body.addEventListener("compositionstart",()=>{composing=true;close();},{signal});
    body.addEventListener("compositionend",()=>{composing=false;change();},{signal});
    document.addEventListener("pointerdown",e=>{
      if (bar?.contains(e.target as Node)) return;
      dragging=body.contains(e.target as Node);
      close();
    },options);
    document.addEventListener("pointerup",()=>{if(dragging){dragging=false;change();}},options);
    document.addEventListener("pointercancel",()=>{dragging=false;close();},options);
    document.addEventListener("keydown",e=>{if(e.key==="Escape" || e.isComposing) close();},options);
    document.addEventListener("focusin",e=>{if(!body.contains(e.target as Node) && !bar?.contains(e.target as Node)) close();},options);
    const adjust=()=>{ if (place) schedule(); };
    document.addEventListener("scroll",adjust,options);
    window.addEventListener("resize",adjust,options);
    window.visualViewport?.addEventListener("resize",adjust,options);
    return ()=>{scope.abort();clearTimeout(timer);cancelAnimationFrame(frame);};
  });
</script>

<div class="selection-bar" role="group" data-selection-bar aria-label={at.composer.selectionTools}
  aria-hidden={!place} inert={!place} bind:this={bar} class:shown={!!place}
  style:left={(place?.x ?? 0)+"px"} style:top={(place?.y ?? 0)+"px"}>
  {#each ["bold","link","ai","hide"] as name,i}
    {@const label = [at.writing.bold,at.writing.link,at.writing.ai,at.composer.hideSelection][i]}
    <button type="button" class="m3-state-layer" title={label} aria-label={label}
      onmousedown={e=>e.preventDefault()} onclick={()=>{close();action(name as "bold"|"link"|"ai"|"hide");}}>
      <Icon icon={["material-symbols:format-bold-rounded","material-symbols:add-link-rounded","material-symbols:auto-awesome-rounded","material-symbols:close-rounded"][i]} width="19"/>
    </button>
  {/each}
</div>

<style>
  .selection-bar { display:flex; align-items:center; gap:.1rem; width:max-content; padding:.2rem; position:absolute; z-index:3; border:1px solid var(--outline-variant); border-radius:2rem; color:var(--on-surface); background:var(--surface-container-high); box-shadow:0 .45rem 1rem rgb(0 0 0 / .12); visibility:hidden; opacity:0; pointer-events:none; }
  .selection-bar.shown { opacity:1; visibility:visible; pointer-events:auto; }
  button { width:36px;height:36px;display:grid;place-items:center;border-radius:50%; }
  button:nth-child(3) { color:var(--primary); }
  button:last-child { color:var(--on-surface-variant); }
  @media(pointer:coarse) { button { width:44px;height:44px; } }
</style>
