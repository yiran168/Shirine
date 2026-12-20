// D1 permits 2,000,000 bytes per row. Reserve space for record headers,
// integer columns, internal identifiers and generated metadata.
export const contentRowBudget = 1_980_000;
export const draftDocumentBudget = 1_000_000;
export const tooLarge = {success:false, code:"CONTENT_TOO_LARGE", error:"内容过大，请将内嵌图片上传到媒体库，或将长文拆分后再保存。"};
const encoder = new TextEncoder();

export function fitsContentRow(row: object, budget=contentRowBudget) {
  let left=budget;
  for (const value of Object.values(row)) {
    if (value==null) continue;
    if (typeof value==="string") left-=encoder.encode(value).byteLength;
    else if (Array.isArray(value) || typeof value==="object")
      left-=encoder.encode(JSON.stringify(value)).byteLength;
    else left-=9;
    if (left<0) return false;
  }
  return true;
}
