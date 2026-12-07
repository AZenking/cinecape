-- 0015_media_favorites(Phase 2A):通用媒体收藏 —— profile_media_favorite
-- 支持收藏任意 media_item(电影/剧集/分集/频道),不局限于 profile_channel_favorite。
-- ⚠️ 本文件与 src/platform/database/schema.ts 必须同步修改(schema.ts 仅为查询层类型);
--    禁止修改 0001~0014 SQL。执行环境 better-sqlite3(foreign_keys=ON / WAL),由 migrate.ts 事务内应用。
--    不设 PRAGMA user_version(预检要求恒为 2,交付代际 2 内独立回滚迁移)。

CREATE TABLE profile_media_favorite (
    household_id TEXT NOT NULL,
    profile_id   TEXT NOT NULL,
    media_id     TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (household_id, profile_id, media_id),
    FOREIGN KEY (household_id, profile_id) REFERENCES profile (household_id, id),
    FOREIGN KEY (household_id, media_id) REFERENCES media_item (household_id, id)
);