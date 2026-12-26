// Only these widget IDs and unitless numbers can reach the public layout.
// A null value inherits the theme (including any custom sidebar configuration).
export const sidebarOrders = {
  primary: ["profile","music","announcement","categories","tags"],
  secondary: ["stats","calendar","toc"],
} as const;
export type Column = keyof typeof sidebarOrders;
export type WidgetId = typeof sidebarOrders[Column][number];
export const cardControls = {
  gap: {min:8, max:24, initial:16, unit:"px"},
  radius: {min:0, max:32, initial:16, unit:"px"},
  opacity: {min:50, max:100, initial:90, unit:"%"},
} as const;
export type CardControl = keyof typeof cardControls;
export type ReadingLayout = Record<CardControl,number|null> & Record<Column,WidgetId[]|null>;

export function defaultLayout(): ReadingLayout {
  return {gap:null, radius:null, opacity:null, primary:null, secondary:null};
}

function validOrder(column:Column, order:unknown): order is WidgetId[]|null {
  const ids:readonly string[]=sidebarOrders[column];
  return order===null || (Array.isArray(order) && order.length===ids.length &&
    new Set(order).size===ids.length && order.every(id=>ids.includes(id)));
}
function validControl(key:CardControl, value:unknown) {
  const {min,max}=cardControls[key];
  return value===null || (typeof value==="number" && Number.isInteger(value) && value>=min && value<=max);
}

export function validLayout(input:unknown): input is ReadingLayout {
  if (!input || typeof input!=="object" || Array.isArray(input) || Object.keys(input).length!==5) return false;
  const data=input as ReadingLayout;
  return validControl("gap",data.gap) && validControl("radius",data.radius) && validControl("opacity",data.opacity)
    && validOrder("primary",data.primary) && validOrder("secondary",data.secondary);
}

export function readLayout(input:unknown):ReadingLayout {
  if (!validLayout(input)) return defaultLayout();
  const {gap,radius,opacity,primary,secondary}=input;
  return {gap,radius,opacity,primary:primary?.slice() ?? null,secondary:secondary?.slice() ?? null};
}

export function sameLayout(a?:ReadingLayout,b?:ReadingLayout) {
  return JSON.stringify(readLayout(a))===JSON.stringify(readLayout(b));
}

// The slot belongs to the position. A missing music player must not shift a
// normal widget into a sticky slot, or cause any widget to render twice.
export function orderWidgets<T extends {type:WidgetId;slot:"top"|"sticky"}>(
  widgets:readonly T[], order:readonly WidgetId[]|null,
) {
  const slots=[...widgets.filter(w=>w.slot==="top"),...widgets.filter(w=>w.slot==="sticky")];
  if (!order) return slots;
  const rank=(widget:T)=>{const index=order.indexOf(widget.type);return index<0?order.length:index;};
  return [...slots].sort((a,b)=>rank(a)-rank(b)).map((widget,i)=>({...widget,slot:slots[i].slot}));
}
