// Additive schema shared by upgrades and fresh installations.
export const signalsSchema = [
  `CREATE TABLE IF NOT EXISTS site_signals (
  day INTEGER NOT NULL, metric TEXT NOT NULL, segment TEXT NOT NULL,
  samples INTEGER NOT NULL, total INTEGER NOT NULL, peak INTEGER NOT NULL,
  PRIMARY KEY(day,metric,segment)
)`,
] as const;
