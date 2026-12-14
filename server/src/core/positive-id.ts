/** Writers must never turn "12-other" or an unsafe integer into an existing row ID. */
export function positiveId(value = ""): number | null {
  const id = Number(value);
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
}
