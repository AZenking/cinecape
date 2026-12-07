-- 0014_quickstart_switchsilent(Phase 1A): 1) profile_quick_start 首页快速启动栏;
-- 2) profile_vod_preferences 增加 switch_silent_mode 列。
-- ⚠️ 本文件与 src/platform/database/schema.ts 必须同步修改(schema.ts 仅为查询层类型);
--    禁止修改 0001~0013 SQL。执行环境 better-sqlite3(foreign_keys=ON / WAL),由 migrate.ts 事务内应用。

-- ==========================================================================
-- 1) profile_quick_start:每 Profile 一行,entries_json 为 JSON 数组,version CAS
-- ==========================================================================

CREATE TABLE profile_quick_start (
    household_id TEXT NOT NULL REFERENCES household(id),
    profile_id   TEXT NOT NULL,
    entries_json TEXT NOT NULL DEFAULT '[]',
    version      INTEGER NOT NULL DEFAULT 1,
    updated_at   TEXT NOT NULL,
    PRIMARY KEY (household_id, profile_id),
    CONSTRAINT profile_quick_start_version_check CHECK (version >= 1),
    CONSTRAINT profile_quick_start_entries_json_check CHECK (json_valid(entries_json)),
    FOREIGN KEY (household_id, profile_id) REFERENCES profile (household_id, id)
);

-- ==========================================================================
-- 2) profile_vod_preferences 增加 switch_silent_mode(默认 0,兼容既有行)
-- ==========================================================================

ALTER TABLE profile_vod_preferences ADD COLUMN switch_silent_mode INTEGER NOT NULL DEFAULT 0;

-- 补 CHECK 约束(新增列)
CREATE TABLE profile_vod_preferences_rebuild AS
SELECT
    household_id,
    profile_id,
    autoplay_next,
    switch_carry_position,
    switch_silent_mode,
    version
FROM profile_vod_preferences;

-- 因涉及子表 profile_vod_preference_operation 的复合外键引用,此处仅用 DROP+重建新表+回填
DROP TABLE profile_vod_preferences;

-- 重建带新 CHECK 约束的表
CREATE TABLE profile_vod_preferences (
    household_id           TEXT NOT NULL REFERENCES household(id),
    profile_id             TEXT NOT NULL,
    autoplay_next          INTEGER NOT NULL DEFAULT 1,
    switch_carry_position  INTEGER NOT NULL DEFAULT 1,
    switch_silent_mode     INTEGER NOT NULL DEFAULT 0,
    version                INTEGER NOT NULL,
    PRIMARY KEY (household_id, profile_id),
    CONSTRAINT profile_vod_preferences_autoplay_next_check CHECK (autoplay_next IN (0, 1)),
    CONSTRAINT profile_vod_preferences_switch_carry_check  CHECK (switch_carry_position IN (0, 1)),
    CONSTRAINT profile_vod_preferences_switch_silent_check CHECK (switch_silent_mode IN (0, 1)),
    CONSTRAINT profile_vod_preferences_version_check       CHECK (version >= 1),
    FOREIGN KEY (household_id, profile_id) REFERENCES profile (household_id, id)
);

-- 回填
INSERT INTO profile_vod_preferences
    (household_id, profile_id, autoplay_next, switch_carry_position, switch_silent_mode, version)
SELECT
    household_id, profile_id, autoplay_next, switch_carry_position, switch_silent_mode, version
FROM profile_vod_preferences_rebuild;

-- 清理
DROP TABLE profile_vod_preferences_rebuild;
