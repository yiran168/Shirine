export interface RecentUpload { key:string; name:string; storage:string; size:number }
// Observe successful uploads in this tab only. Never retain URLs, clipboard
// contents, or a previous account's upload list across editing sessions.
const listeners=new Set<(file:RecentUpload)=>void>();
export function observeUploads(listener:(file:RecentUpload)=>void) {
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function trackUpload() {
  const active=Array.from(listeners);
  return (file:RecentUpload)=>{
    for (const listener of active) if(listeners.has(listener)) listener(file);
  };
}
export function editingUploads() {
  const files:RecentUpload[]=[];
  let stop:(()=>void)|undefined;
  return {
    start() { stop?.(); files.length=0; stop=observeUploads(file=>files.push(file)); },
    end() { stop?.(); stop=undefined; return files.splice(0); },
  };
}
