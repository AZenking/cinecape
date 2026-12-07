-- 0014_quickstart_switchsilent 回滚:
-- 1) 删除 profile_quick_start 表
-- 2) profile_vod_preferences 移除 switch_silent_mode 列(重建回填)

DROP TABLE IF EXISTS profile_quick_start;

-- profile_vod_preferences 移列:重建回填
CREATE TABLE profile_vod_preferences_rebuild AS
SELECT
    household_id,
    profile_id,
    autoplay_next,
    switch_carry_position,
    version
FROM profile_vod_preferences;

DROP TABLE profile_vod_preferences;

CREATE TABLE profile_vod_preferences (
    household_id           TEXT NOT NULL REFERENCES household(id),
    profile_id             TEXT NOT NULL,
    autoplay_next          INTEGER NOT NULL DEFAULT 1,
    switch_carry_position  INTEGER NOT NULL DEFAULT 1,
    version                INTEGER NOT NULL,
    PRIMARY KEY (household_id, profile_id),
    CONSTRAINT profile_vod_preferences_autoplay_next_check CHECK (autoplay_next IN (0, 1)),
    CONSTRAINT profile_vod_preferences_switch_carry_check  CHECK (switch_carry_position IN (0, 1)),
    CONSTRAINT profile_vod_preferences_version_check       CHECK (version >= 1),
    FOREIGN KEY (household_id, profile_id) REFERENCES profile (household_id, id)
);

INSERT INTO profile_vod_preferences
    (household_id, profile_id, autoplay_next, switch_carry_position, version)
SELECT
    household_id, profile_id, autoplay_next, switch_carry_position, version
FROM profile_vod_preferences_rebuild;

DROP TABLE profile_vod_preferences_rebuild;
