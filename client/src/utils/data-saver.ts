import { browserStorage } from "./browser-storage";

export const dataKey="shirine:network";
export const readingChange="shirine:reading-change";
export type DataMode="auto"|"save"|"normal";
type Connection=EventTarget & {saveData?:boolean;effectiveType?:string};
function connection(){
  return typeof navigator==="undefined"?undefined:(navigator as Navigator & {connection?:Connection}).connection;
}
export function dataMode():DataMode {
  const value=browserStorage.getItem(dataKey);
  return value==="save" || value==="normal"?value:"auto";
}
export function saveData(mode=dataMode(),network:Pick<Connection,"saveData"|"effectiveType">|undefined=connection()){
  return mode==="save" || (mode==="auto" && (!!network?.saveData || /^(?:slow-)?2g$/.test(network?.effectiveType??"")));
}
export function applyDataMode(mode:DataMode) {
  if (mode!==dataMode())browserStorage.setItem(dataKey,mode);
  const root=document.documentElement;
  const current=saveData(mode);
  if (root.classList.contains("save-data")===current)return;
  root.classList.toggle("save-data",current);
  window.dispatchEvent(new Event(readingChange));
}
export function observeDataMode(signal:AbortSignal,change:(mode:DataMode)=>void) {
  const refresh=()=>{
    const value=dataMode();
    change(value);
    applyDataMode(value);
  };
  connection()?.addEventListener?.("change",refresh,{signal});
  window.addEventListener("pageshow",refresh,{signal});
  window.addEventListener("storage",e=>{if(!e.key || e.key===dataKey)refresh();},{signal});
  refresh();
}
