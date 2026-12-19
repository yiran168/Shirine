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
  replaceOnce("r.src=e}releaseTextures()", "r.onerror=" + signal + ",r.src=e}releaseTextures()");
  return source;
}
