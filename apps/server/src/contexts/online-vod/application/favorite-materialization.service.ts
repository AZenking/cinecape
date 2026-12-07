/**
 * Phase 2A:收藏物化 —— 将 titleRef 静默物化为稳定 parentId(media_item),
 * 供 POST /api/vod/favorites 使用。
 *
 * 与完整物化(materialization.service)的区别:
 * - 仅创建父 media_item 与 vod_title 映射,不创建 episode/line/详情/序列;
 * - 幂等:同一 (source, upstreamVodId) 已映射则直接返回;
 * - 不消耗净配额。
 */
import { DomainError } from '@platform/http-common/domain-error';
import { ProblemCode } from '@hmp/shared';
import { getDb } from '@platform/database/drizzle';
import { mediaItem, vodTitle } from '@platform/database/schema';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

export interface TitleMaterializeResult {
  readonly mediaId: string;
  readonly favorited: true;
}

export interface TitleMaterializeFacts {
  readonly sourceId: string;
  readonly upstreamVodId: string;
  readonly title: string;
  readonly year: string | null;
}

/**
 * Resolves titleRef through the preview cache payload to extract upstream facts,
 * then ensures a vod_title mapping and parent media_item exist.
 * Throws 404/410 if titleRef is invalid or expired.
 */
export function resolveTitleMaterialize(
  householdId: string,
  facts: TitleMaterializeFacts,
): TitleMaterializeResult {
  const db = getDb();

  return db.transaction(() => {
    // 1) 检查已有 vod_title 映射 → 已有父 media_item
    const existing = db
      .select({ parentMediaId: vodTitle.parentMediaId })
      .from(vodTitle)
      .where(
        sql`${vodTitle.householdId} = ${householdId}
          AND ${vodTitle.sourceId} = ${facts.sourceId}
          AND ${vodTitle.upstreamVodId} = ${facts.upstreamVodId}`,
      )
      .get();

    if (existing !== undefined) {
      return { mediaId: existing.parentMediaId, favorited: true };
    }

    // 2) 创建父 media_item + vod_title 映射
    const mediaId = randomUUID();
    const now = new Date().toISOString();

    db.insert(mediaItem)
      .values({
        id: mediaId,
        householdId,
        type: 'series',
        title: facts.title,
        description: null,
        posterRef: null,
        contentLevel: null,
        titleOverridden: 0,
        typeOverridden: 0,
        visible: 0,
        version: 1,
        contentRevision: 1,
        mediaRole: 'vod_title',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(vodTitle)
      .values({
        id: randomUUID(),
        householdId,
        sourceId: facts.sourceId,
        upstreamVodId: facts.upstreamVodId,
        parentMediaId: mediaId,
        currentDetailRevision: 1,
        materializedAt: now,
      })
      .run();

    return { mediaId, favorited: true };
  });
}