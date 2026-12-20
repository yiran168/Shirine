// Mirror limits of D1 that vanilla SQLite does not enforce. Check the SQL
// generated in tests, including query builders and migration statements.
// https://developers.cloudflare.com/d1/platform/limits/
const utf8 = new TextEncoder();
const bytes = text => utf8.encode(text).length;
const quoted = /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//g;

export function checkD1Statement(query, parameters = []) {
  if (bytes(query) > 100_000) throw new Error("D1 statement exceeds 100,000 bytes");
  if (parameters.length > 100) throw new Error("D1 statement exceeds 100 bound parameters");
  for (const value of parameters) {
    if ((typeof value === "string" ? bytes(value) : value?.byteLength || 0) > 2_000_000)
      throw new Error("D1 bound value exceeds 2,000,000 bytes");
  }
  const visible = query.replace(quoted, " ");
  // Independent branches in sibling subqueries are counted separately.
  const counts = [1];
  for (const [token] of visible.matchAll(/\(|\)|\b(?:UNION|INTERSECT|EXCEPT)\b/gi)) {
    if (token === "(") counts.push(1);
    else if (token === ")") counts.pop();
    else if (++counts[counts.length - 1] > 5) throw new Error("D1 compound statement exceeds five SELECT terms");
  }
}

export function migrationStatements(source) {
  const statements = [];
  let start = 0, trigger = false, caseDepth = 0;
  const tokens = new RegExp(quoted.source + "|;|\\b(?:BEGIN|CASE|END)\\b", "gi");
  for (const match of source.matchAll(tokens)) {
    const token = match[0].toUpperCase();
    if (token === "BEGIN" && /^\s*CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(source.slice(start,match.index).replace(quoted," "))) {
      trigger = true;
    } else if (trigger) {
      if (token === "CASE") caseDepth++;
      if (token === "END") {
        if (caseDepth) caseDepth--;
        else trigger = false;
      }
    } else if (token === ";") {
      const sql=source.slice(start,match.index+1);
      if (sql.replace(quoted," ").trim()!==";") {
        checkD1Statement(sql);
        statements.push(sql);
      }
      start = match.index + 1;
    }
  }
  if (source.slice(start).replace(quoted," ").trim()) {
    checkD1Statement(source.slice(start));
    statements.push(source.slice(start));
  }
  return statements;
}

export function checkMigration(source) {
  return migrationStatements(source).length;
}
