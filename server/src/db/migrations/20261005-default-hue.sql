-- Apply the requested blue default once. Preserve all other settings and later edits.
UPDATE site_configs
SET value = json_set(value, '$.themeColor.hue', 240), updated_at = unixepoch()
WHERE key = 'site' AND json_valid(value)
  AND CAST(json_extract(value, '$.themeColor.hue') AS TEXT) IN ('315', '320')
  AND NOT EXISTS (SELECT 1 FROM system_configs WHERE key = 'migration_default_hue_20261005');

INSERT OR IGNORE INTO system_configs (key, value, updated_at)
VALUES ('migration_default_hue_20261005', 'true', unixepoch());
