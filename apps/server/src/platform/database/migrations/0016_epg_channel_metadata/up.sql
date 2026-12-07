-- 0016_epg_channel_metadata(Phase 3):EPG 频道类型与能力角标 —— 为 epg_channel 表新增 categories 与 capabilities 列
-- categories:JSON 字符串数组(如 '["电影","新闻"]'),NOT NULL 默认 '[]'
-- capabilities:JSON 字符串数组(如 '["HD","多音轨"]'),NOT NULL 默认 '[]'
-- ⚠️ 本文件与 src/platform/database/schema.ts 必须同步修改(schema.ts 仅为查询层类型);
--    禁止修改 0001~0015 SQL。执行环境 better-sqlite3(foreign_keys=ON / WAL),由 migrate.ts 事务内应用。
--    不设 PRAGMA user_version(预检要求恒为 2,交付代际 2 内独立回滚迁移)。

ALTER TABLE epg_channel ADD COLUMN categories TEXT NOT NULL DEFAULT '[]';
ALTER TABLE epg_channel ADD COLUMN capabilities TEXT NOT NULL DEFAULT '[]';