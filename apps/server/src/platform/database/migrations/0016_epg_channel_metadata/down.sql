-- 0016_epg_channel_metadata 回滚:删除 epg_channel 的 categories 与 capabilities 列
-- SQLite 不支持 DROP COLUMN 的旧版本(<3.35)兼容做法:重建表。
-- 不设 PRAGMA user_version(预检要求恒为 2)

-- 重建 epg_channel 表(不含 categories / capabilities)
CREATE TABLE epg_channel_new (
    household_id     TEXT NOT NULL,
    source_id        TEXT NOT NULL,
    xmltv_channel_id TEXT NOT NULL,
    display_name     TEXT NOT NULL,
    conflicted       INTEGER NOT NULL DEFAULT 0 CHECK(conflicted IN (0, 1)),
    icon_url         TEXT,
    PRIMARY KEY (household_id, source_id, xmltv_channel_id),
    FOREIGN KEY (household_id, source_id) REFERENCES media_source (household_id, id)
);
INSERT INTO epg_channel_new (household_id, source_id, xmltv_channel_id, display_name, conflicted, icon_url)
    SELECT household_id, source_id, xmltv_channel_id, display_name, conflicted, icon_url FROM epg_channel;
DROP TABLE epg_channel;
ALTER TABLE epg_channel_new RENAME TO epg_channel;