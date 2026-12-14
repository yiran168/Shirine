-- Append the missing preset only to the previous five-platform layout.
-- Do not reconstruct the array or restore removed links on a later deploy.
UPDATE site_configs
SET value = json_insert(value, '$.links[#]', json('{"name":"飞书","icon":"feishu","url":"https://www.feishu.cn/"}')),
    updated_at = unixepoch()
WHERE key = 'profile' AND json_valid(value) AND json_array_length(value, '$.links') = 5
  AND NOT EXISTS (SELECT 1 FROM system_configs WHERE key = 'migration_profile_feishu_20261214')
  AND (
    SELECT count(DISTINCT json_extract(link.value, '$.icon'))
    FROM json_each(site_configs.value, '$.links') AS link
    WHERE link.type = 'object'
      AND json_extract(link.value, '$.icon') IN (
        'fa6-brands:twitter', 'fa6-brands:steam', 'fa6-brands:github', 'fa6-brands:bilibili', 'fa6-brands:qq'
      )
      AND lower(trim(coalesce(json_extract(link.value, '$.name'), ''))) NOT IN ('飞书', 'feishu', 'lark')
      AND coalesce(json_extract(link.value, '$.url'), '') NOT LIKE '%feishu.cn%'
      AND coalesce(json_extract(link.value, '$.url'), '') NOT LIKE '%larksuite.com%'
  ) = 5;

INSERT OR IGNORE INTO system_configs (key, value, updated_at)
VALUES ('migration_profile_feishu_20261214', 'true', unixepoch());
