-- 0015_media_favorites 回滚:删除 profile_media_favorite 表
-- 不设 PRAGMA user_version(预检要求恒为 2)

DROP TABLE IF EXISTS profile_media_favorite;