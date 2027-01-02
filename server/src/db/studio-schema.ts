// Additive schema shared by upgrades and fresh installations.
export const studioSchema = [
  `CREATE TABLE IF NOT EXISTS studio_spend (
 id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, task TEXT NOT NULL, model TEXT NOT NULL,
 units INTEGER NOT NULL, cost INTEGER NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
)`,
  `CREATE INDEX IF NOT EXISTS studio_budget ON studio_spend(month,task)`,
  `CREATE TABLE IF NOT EXISTS studio_results (
 id INTEGER PRIMARY KEY AUTOINCREMENT, task TEXT NOT NULL, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
 language TEXT NOT NULL, sources TEXT NOT NULL, content TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft',
 actor INTEGER REFERENCES users(id) ON DELETE SET NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
 reviewed INTEGER REFERENCES users(id) ON DELETE SET NULL, revision INTEGER NOT NULL DEFAULT 1
)`,
  `CREATE INDEX IF NOT EXISTS studio_article ON studio_results(post_id,task,state)`,
  `CREATE TABLE IF NOT EXISTS studio_runs (
 task TEXT NOT NULL, week INTEGER NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
 PRIMARY KEY(task,week)
)`,
] as const;
