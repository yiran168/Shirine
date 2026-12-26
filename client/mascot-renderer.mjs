// The bundled Cubism renderer eagerly builds 79 blend modes × 3 mask
// variants. A model using only the standard modes needs none of these.
// Leave the distributed file untouched and transform the served copy only.
export function prepareMascotRenderer(source) {
  function replaceOnce(marker, replacement) {
    const at = source.indexOf(marker);
    if (at < 0 || source.indexOf(marker, at + marker.length) !== -1) {
      throw new Error("Live2D renderer changed. Review lazy blend compilation before deploying: " + marker);
    }
    source = source.slice(0, at) + replacement + source.slice(at + marker.length);
  }
  const get = "this._blendShaderSetMap.get(";
  if (source.split(get).length !== 3) throw new Error("Expected two Live2D blend consumers");
  // Capture the numeric base before the vendor's loop increments it. Generate
  // all three mask variants together on first use, as in the original renderer.
  replaceOnce("registerBlendShader(){", `
    shirineBlendIndex(key) {
      const blend = this._blendShaderSetMap.get(key);
      if (!this._shaderSets[blend.base].shaderProgram) {
        this.generateBlendShader(blend.color, blend.alpha, blend.base);
      }
      return blend.base;
    }
    registerBlendShader(){this._blendShaderSetMap.clear();`);
  for (const [color, alpha] of [["s", "c"], ["p", "m"]]) {
    const key = `this._colorBlendMap.get(${color})+this._alphaBlendMap.get(${alpha})`;
    replaceOnce(get + key + ")", "this.shirineBlendIndex(" + key + ")");
  }
  const register = "this._blendShaderSetMap.set(this._colorBlendMap.get(this._colorBlendValues[e])+this._alphaBlendMap.get(this._alphaBlendValues[t]),";
  replaceOnce("this.generateBlendShader(n,a,r)," + register + "r)", register + "{base:r,color:n,alpha:a})");
  const program = "this._shaderSets[e].shaderProgram";
  replaceOnce("this.gl.deleteProgram(" + program + ")", program + "&&this.gl.deleteProgram(" + program + ")");
  // Detached texture images do not bubble load failures up to the document.
  // Forward the failure in both runtime versions, without sharing asset URLs.
  const signal = '()=>window.dispatchEvent(new Event("shirine-texture-error"))';
  replaceOnce("i.onerror=()=>{}", "i.onerror=" + signal);
  // The model3 renderer normally allocates an Image after parsing motions.
  // Keep its actual WebGL upload unchanged. A prepared image may already
  // have emitted its load/error event before the widget is ready.
  replaceOnce('let r=new Image;r.crossOrigin=`anonymous`,r.addEventListener(`load`,()=>{',
    'let r=window.shirineTakeTexture?.(e) ?? new Image;const upload=()=>{');
  replaceOnce("n(a)},{passive:!0}),r.src=e}releaseTextures()", `n(a)};
    const fail=${signal};
    if(typeof r.then==="function") {
      r.then(image=>{
        if(!image?.naturalWidth) return fail();
        r=image;
        upload();
      }).catch(fail);
      return;
    }
    if(r.src && r.complete) {
      queueMicrotask(r.naturalWidth ? upload : fail);
      return;
    }
    r.onload=()=>{r.onload=r.onerror=null;upload()};
    r.onerror=()=>{r.onload=r.onerror=null;fail()};
    if(!r.src) { r.crossOrigin="anonymous"; r.src=e; }
  }releaseTextures()`);
  return source;
}

// Keep the runtime in its own document. Browsers can stream the preloads at
// the top of the frame and start the renderer without another round trip.
export function packMascotFrame(html, script) {
  const tag = /<script defer src="\/pio\/l2d-widget\.min\.js(?:\?[^"]*)?"><\/script>/g;
  if (html.match(tag)?.length !== 1 || /<\/?script\b|<!--/i.test(script)) {
    throw new Error("Cannot inline this Live2D renderer safely. Check the frame and vendor script.");
  }
  return html.replace(tag, () => `<script data-shirine-renderer>\n${script}\n</script>`);
}
