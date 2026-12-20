import { markdownTables } from "./editor-markdown";

export const tableActions = ["rowBefore","rowAfter","deleteRow","columnBefore","columnAfter","deleteColumn","removeTable"] as const;
export type TableAction = typeof tableActions[number];
export type Cell = { row: number; column: number; rows: number; columns: number };
export type Size = { rows: number; columns: number };
type SourceTable = Cell & { lines: string[][]; start: number; end: number; newline: string };

export function validSize(rows:number, columns:number) {
  return Number.isInteger(rows) && rows >= 2 && rows <= 30 && Number.isInteger(columns) && columns >= 1 && columns <= 12;
}

function markdownRow(cells:string[]) {
  return "| " + cells.join(" | ") + " |";
}
export function insertMarkdownTable(source:string, after:number, size:Size) {
  if (!validSize(size.rows,size.columns)) return;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const rows = Array(size.rows).fill(markdownRow(Array(size.columns).fill("")));
  rows.splice(1,0,markdownRow(Array(size.columns).fill("---")));
  const left = source.slice(0,after), right = source.slice(after);
  const start = left + (left ? newline.repeat(left.endsWith(newline) ? 1 : 2) : "");
  return { text: start + rows.join(newline) + newline.repeat(2) + right, caret:start.length + 2 };
}

/** Markdown uses the backslash immediately preceding a pipe to escape it.
 * Keep raw cell Markdown, including code, links and escaped delimiters. */
function cells(line:string, at = -1) {
  const boundaries: number[] = [];
  let escape = false;
  for (let i=0;i<line.length;i++) {
    if (!escape && line[i] === "|") boundaries.push(i);
    escape = line[i] === "\\" && !escape;
  }
  if (!boundaries.length) return;
  const from = line.slice(0,boundaries[0]).trim() ? -1 : boundaries.shift()!;
  const last = boundaries[boundaries.length-1];
  const to = last !== undefined && !line.slice(last+1).trim() ? boundaries.pop()! : line.length;
  const positions = [from,...boundaries,to];
  const values = positions.slice(1).map((end,i) => line.slice(positions[i]+1,end).trim());
  return {values,column:boundaries.filter(boundary => boundary < at).length};
}

export function locateTable(source:string, caret:number, spans?: [number, number][]): SourceTable | null {
  const lineStart = source.lastIndexOf("\n",caret-1)+1;
  const lineEnd = source.indexOf("\n",caret);
  if (!source.slice(lineStart,lineEnd<0 ? undefined : lineEnd).includes("|")) return null;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const index = source.slice(0,lineStart).split("\n").length-1;
  const span = (spans ?? markdownTables(source)).find(([begin,end])=>index>=begin && index<end);
  if (!span) return null;
  const [first, endLine] = span;
  const raw = source.split(newline);
  const lines: string[][] = [];
  let column = 0;
  for (let i=first; i<endLine; i++) {
    const part = cells(raw[i],caret-lineStart);
    if (!part || (lines.length && part.values.length !== lines[0].length)) return null;
    if (i === index) column = part.column;
    lines.push(part.values);
  }
  if (lines.length<2 || !lines[1].every(s => /^:?-+:?$/.test(s))) return null;
  const start = first ? raw.slice(0,first).join(newline).length+newline.length : 0;
  const end = start + raw.slice(first,endLine).join(newline).length;
  return {start,end,newline,lines,row: Math.max(0,index-first-1),column,rows:lines.length-1,columns:lines[0].length};
}

export function allowedTableAction(cell: Cell, action:TableAction) {
  if (action === "deleteColumn") return cell.columns > 1;
  if (action === "deleteRow") return cell.rows > 1;
  return true;
}

/** Keep exactly one Markdown header and one separator, even if the author
 * inserts above or deletes the first row. */
export function editMarkdownTable(source:string, caret:number, action:TableAction) {
  const cell = locateTable(source,caret);
  if (!cell || !allowedTableAction(cell,action)) return;
  const {lines,start,end,newline,columns} = cell;
  if (action === "removeTable") return {text:source.slice(0,start)+source.slice(end),caret:start};
  let {row,column} = cell;
  const separator = lines.splice(1,1)[0];
  if (action === "rowBefore" || action === "rowAfter") {
    if (action === "rowAfter") row++;
    lines.splice(row,0,Array(columns).fill(""));
  } else if (action === "deleteRow") {
    lines.splice(row,1);
    row = Math.min(row,lines.length-1);
  } else if (action === "deleteColumn") {
    for (const line of [...lines,separator]) line.splice(column,1);
    column = Math.min(column,columns-2);
  } else {
    if (action === "columnAfter") column++;
    for (const line of lines) line.splice(column,0,"");
    separator.splice(column,0,"---");
  }
  const left = lines[row].slice(0,column).join(" | ");
  lines.splice(1,0,separator);
  const next = lines.map(markdownRow);
  const rowStart = row === 0 ? 0 : next.slice(0,row+1).join(newline).length+newline.length;
  const position = start+rowStart+2+(column?left.length+3:0);
  return {text:source.slice(0,start)+next.join(newline)+source.slice(end),caret:position};
}
