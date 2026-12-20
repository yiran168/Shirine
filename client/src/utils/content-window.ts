type Payload = {
  success:boolean;
  data?:unknown;
  nextOffset?:number|null;
  pagination?:{totalPages?:number; total?:number};
  linkedPages?:number[];
  legal?:unknown;
};

// Protect browser and server-side readers from a repeated page. Older API
// releases may return all records or use page numbers during a rolling deploy.
export async function collectWindows(load:(offset:number,page:number)=>Promise<Payload|null>, maxReads=Infinity) {
  let first:Payload|undefined;
  const data=new Map<number,any>();
  let offset=0;
  for(let page=1; page<=maxReads; page++) {
    const current=await load(offset,page);
    if(!current?.success || !Array.isArray(current.data)) return null;
    first ??= current;
    const before=data.size;
    for(const row of current.data) {
      if(!Number.isSafeInteger(row?.id) || row.id<1) return null;
      data.set(row.id,row);
    }
    if(current.nextOffset!=null) {
      if(!Number.isSafeInteger(current.nextOffset) || current.nextOffset<=offset) return null;
      offset=current.nextOffset;
    } else if(page>=(current.pagination?.totalPages??1)) {
      if(current.pagination?.total!=null && current.pagination.total!==data.size) return null;
      return {...first,data:[...data.values()],nextOffset:null};
    }
    if(data.size===before) return null;
  }
  // Only public SSR supplies a finite budget. Keep the successfully read
  // prefix and cursor instead of showing an empty site on very large blogs.
  // A failed request or corrupt cursor still aborts above. Admin lists always
  // require the complete result before they allow edits.
  if (first && offset && Number.isFinite(maxReads)) {
    return {...first, data:[...data.values()], nextOffset:offset};
  }
  return null;
}
