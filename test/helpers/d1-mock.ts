import { AsyncLocalStorage } from "node:async_hooks";
import { checkD1Statement } from "../../scripts/d1-statement-check.mjs";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Track actual executions, not prepare/bind calls. Keep concurrent requests
// independent and count transactions once, as Cloudflare does for db.batch.
const budget = new AsyncLocalStorage<{ count:number }>();
function recordQuery() {
  const current = budget.getStore();
  if (current) current.count++;
}
export async function withD1Budget<T>(run: () => Promise<T>, report?: (n:number) => void) {
  const usage = {count:0};
  const result = await budget.run(usage,run);
  report?.(usage.count);
  // Check outside the route so a catch block cannot swallow a failed test.
  if (usage.count > 50) throw new Error("D1 exceeds 50 queries per request: "+usage.count);
  return result;
}

export interface D1Meta {
  changes: number;
  last_row_id: number;
  duration: number;
  served_by?: string;
  size_after?: number;
  rows_read?: number;
  rows_written?: number;
}

export interface D1Response<T = unknown> {
  success: boolean;
  meta: D1Meta;
  results?: T[];
  error?: string;
}

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: D1Meta;
  error?: string;
}

export class MockD1PreparedStatement {
  constructor(
    private db: Database,
    private query: string,
    private params: any[] = []
  ) {}

  bind(...values: any[]): MockD1PreparedStatement {
    checkD1Statement(this.query, values);
    return new MockD1PreparedStatement(this.db, this.query, values);
  }

  async run<T = unknown>(): Promise<D1Response<T>> {
    recordQuery();
    try {
      const stmt = this.db.query(this.query);
      const res = stmt.run(...this.params);
      return {
        success: true,
        meta: {
          changes: Number(res.changes),
          last_row_id: Number(res.lastInsertRowid),
          duration: 1,
        },
        results: [],
      };
    } catch (err: any) {
      throw err;
    }
  }

  async all<T = unknown>(): Promise<D1Result<T>> {
    recordQuery();
    try {
      const stmt = this.db.query(this.query);
      const rows = (stmt.all(...this.params) as T[]) || [];
      return {
        results: rows,
        success: true,
        meta: {
          changes: 0,
          last_row_id: 0,
          duration: 1,
        },
      };
    } catch (err: any) {
      throw err;
    }
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    recordQuery();
    const stmt = this.db.query(this.query);
    return stmt.values(...this.params) as T[];
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    recordQuery();
    const stmt = this.db.query(this.query);
    const row = stmt.get(...this.params) as any;
    if (!row) return null;
    if (colName) return row[colName] ?? null;
    return row as T;
  }

  // Internal execution for transactions
  _executeInTransaction(): D1Response<any> {
    const stmt = this.db.query(this.query);
    // D1 batches return rows for read statements as well as write metadata.
    if (/^\s*(?:SELECT|PRAGMA)\b/i.test(this.query)) {
      return {
        success: true, results: stmt.all(...this.params),
        meta: { changes: 0, last_row_id: 0, duration: 1,
          size_after: (this.db.query("SELECT page_count * page_size AS bytes FROM pragma_page_count, pragma_page_size").get() as {bytes:number}).bytes,
        },
      };
    }
    const res = stmt.run(...this.params);
    return {
      success: true,
      meta: {
        changes: Number(res.changes),
        last_row_id: Number(res.lastInsertRowid),
        duration: 1,
      },
      results: [],
    };
  }
}

export class MockD1Database {
  public sqlite: Database;

  constructor(memory = true, customPath?: string) {
    this.sqlite = new Database(customPath || ":memory:");
  }

  prepare(query: string): MockD1PreparedStatement {
    checkD1Statement(query);
    return new MockD1PreparedStatement(this.sqlite, query);
  }

  async batch<T = unknown>(statements: MockD1PreparedStatement[]): Promise<D1Response<T>[]> {
    recordQuery();
    const results: D1Response<T>[] = [];
    this.sqlite.query("BEGIN").run();
    try {
      for (const stmt of statements) {
        results.push(stmt._executeInTransaction());
      }
      this.sqlite.query("COMMIT").run();
      return results;
    } catch (err) {
      this.sqlite.query("ROLLBACK").run();
      throw err;
    }
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    recordQuery();
    this.sqlite.exec(sql);
    return { count: 1, duration: 1 };
  }

  async dump(): Promise<ArrayBuffer> {
    return new ArrayBuffer(0);
  }

  close(): void {
    this.sqlite.close();
  }
}

export function createMockD1Database(initSchema = true): MockD1Database {
  const d1 = new MockD1Database();
  if (initSchema) {
    const schemaPath = resolve(__dirname, "../../server/src/db/schema.sql");
    const sql = readFileSync(schemaPath, "utf-8");
    d1.sqlite.exec(sql);
  }
  return d1;
}
