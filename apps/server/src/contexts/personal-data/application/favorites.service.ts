import { DomainError, createDomainError } from '@platform/http-common/domain-error';
import { loadAvailableMediaIdSet } from '@contexts/policy';
import { loadLiveChannelWindows, type LiveChannelProjection } from '@contexts/live-tv';
import { toPublicMedia } from '@contexts/media-catalog';
import type { ExperienceProgrammeDto, PublicMediaDto } from '@hmp/shared';
import { decodePersonalCursor, encodePersonalCursor, type PersonalCursorPayload } from '@contexts/personal-data/infrastructure/signed-cursor';
import {
  personalDataStore,
  type FavoriteRow,
  type KeysetAnchor,
  type MediaFavoriteRow,
  type MediaItemRow,
} from '@contexts/personal-data/application/personal-data-store.port';

/**
 * 收藏服务(T098,005 contracts/api.md §4、data-model.md §4):
 *
 * - 主键 (household_id,profile_id,media_id);媒体必须为 channel 且添加时可用;
 *   「created_at 首次收藏固定,重复 PUT 不更新;DELETE 不存在也 204,取消后重新
 *   收藏为新时间」—— INSERT OR IGNORE 保持首行(幂等),DELETE 直接删(幂等);
 * - 列表按 (created_at DESC,media_id DESC) 键集分页;索引同顺序
 *   (profile_channel_favorite_profile_listed_key),signed cursor 绑定
 *   家庭/Profile/列表类型(signed-cursor.ts);不可用频道保留关系并返回
 *   unavailable 摘要,可取消但不可播放;
 * - 身份只从服务端当前 Profile 推导(控制器经 CurrentProfileGuard 注入),
 *   不接受任何 body/query 身份声明。
 *
 * 008-repository-extraction(T005):数据访问经 PersonalDataStore 端口(ADR-0015 D1,
 * 查询逐字迁移至 infrastructure/personal-data-store.drizzle.ts;事务经端口原样保留)。
 */

/** 收藏列表页(契约 GET /me/favorites/channels) */
export interface FavoriteChannelItem {
  readonly media: PublicMediaDto;
  /** 首次收藏时间(重复 PUT 不更新) */
  readonly createdAt: string;
  readonly current: ExperienceProgrammeDto | null;
  readonly next: ExperienceProgrammeDto | null;
}

export interface FavoriteChannelPage {
  readonly items: readonly FavoriteChannelItem[];
  /** null = 没有更多;非空 = 下一页 signed cursor */
  readonly nextCursor: string | null;
}

/** 键集分页键(created_at DESC,media_id DESC) */
interface KeysetKey {
  readonly sortAt: string;
  readonly mediaId: string;
}

function keyOfFavorite(row: FavoriteRow): KeysetKey {
  return { sortAt: row.createdAt, mediaId: row.mediaId };
}

/** 下一页游标(仅当本页取满 limit 时才可能还有更多) */
function nextCursorFor(
  rows: readonly FavoriteRow[],
  limit: number,
  identity: { readonly householdId: string; readonly profileId: string },
): string | null {
  if (rows.length < limit) {
    return null;
  }
  const last = rows[rows.length - 1];
  if (last === undefined) {
    return null;
  }
  const key = keyOfFavorite(last);
  const payload: PersonalCursorPayload = {
    type: 'favorites',
    householdId: identity.householdId,
    profileId: identity.profileId,
    sortAt: key.sortAt,
    mediaId: key.mediaId,
  };
  return encodePersonalCursor(payload);
}

/** GET /me/favorites/channels:键集分页 + unavailable 摘要 + current/next */
export function listFavoriteChannels(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly cursor?: string;
  readonly limit: number;
}): FavoriteChannelPage {
  const identity = { householdId: input.householdId, profileId: input.profileId };
  const store = personalDataStore();
  let anchor: KeysetAnchor | null = null;
  if (input.cursor !== undefined) {
    const payload = decodePersonalCursor(input.cursor, { type: 'favorites', ...identity });
    anchor = { sortAt: payload.sortAt, mediaId: payload.mediaId };
  }
  const rows = store.listFavoriteRowsAfter(identity.householdId, identity.profileId, anchor, input.limit);
  if (rows.length === 0) {
    return { items: [], nextCursor: null };
  }

  // 媒体摘要(unavailable 保留)+ 可用性 + current/next(复用直播批量投影,查询次数固定)
  const mediaIds = rows.map((row) => row.mediaId);
  const mediaRows = store.listMediaRowsByIds(identity.householdId, mediaIds);
  const mediaById = new Map<string, MediaItemRow>(mediaRows.map((row) => [row.id, row] as const));
  const availableIds = loadAvailableMediaIdSet(identity.householdId);
  const projections = new Map<string, LiveChannelProjection>(
    loadLiveChannelWindows(identity.householdId, Date.now(), { mediaIds, includeProgrammes: true }).map(
      (projection) => [projection.mediaId, projection] as const,
    ),
  );

  const items = rows.map((row) => {
    const media = mediaById.get(row.mediaId);
    const projection = projections.get(row.mediaId);
    const publicMedia = toPublicMedia({
      id: row.mediaId,
      type: media?.type ?? 'channel',
      title: media?.title ?? '',
      description: media?.description ?? null,
      posterRef: media?.posterRef ?? null,
      contentLevel: media?.contentLevel ?? null,
      available: availableIds.has(row.mediaId),
    });
    return {
      media: publicMedia,
      createdAt: row.createdAt,
      current: projection?.current ?? null,
      next: projection?.next ?? null,
    } satisfies FavoriteChannelItem;
  });
  return { items, nextCursor: nextCursorFor(rows, input.limit, identity) };
}

/**
 * PUT /me/favorites/channels/{mediaId}:幂等添加。
 * - 不存在/跨家庭 → 404 MEDIA_NOT_FOUND 同形(不泄露跨家庭存在性);
 * - 非频道或不可用 → 400 VALIDATION_FAILED;
 * - INSERT OR IGNORE:重复 PUT 不更新 created_at(幂等,不报错)。
 */
export function addFavoriteChannel(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly mediaId: string;
  readonly at?: string;
}): void {
  const store = personalDataStore();
  const media = store.findMediaIdAndType(input.householdId, input.mediaId);
  if (media === undefined) {
    throw createDomainError('MEDIA_NOT_FOUND');
  }
  if (media.type !== 'channel') {
    throw new DomainError(400, 'VALIDATION_FAILED', '仅频道可以收藏');
  }
  const availableIds = loadAvailableMediaIdSet(input.householdId);
  if (!availableIds.has(input.mediaId)) {
    throw new DomainError(400, 'VALIDATION_FAILED', '不可用频道暂不能收藏');
  }
  const createdAt = input.at ?? new Date().toISOString();
  store.insertFavoriteRow(input.householdId, input.profileId, input.mediaId, createdAt);
}

/**
 * DELETE /me/favorites/channels/{mediaId}:幂等取消。
 * 已不存在仍 204;允许取消已失效频道收藏(不校验可用性/类型,仅按主键删除)。
 */
export function removeFavoriteChannel(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly mediaId: string;
}): void {
  personalDataStore().deleteFavoriteRow(input.householdId, input.profileId, input.mediaId);
}

/* ── 通用媒体收藏(Phase 2A:0015) ── */

/** 通用收藏列表页(契约 GET /me/favorites/media) */
export interface FavoriteMediaItem {
  readonly mediaId: string;
  readonly type: string;
  readonly title: string;
  readonly posterRef: string | null;
  readonly createdAt: string;
  readonly available: boolean;
}

export interface FavoriteMediaPage {
  readonly items: readonly FavoriteMediaItem[];
  readonly nextCursor: string | null;
}

function keyOfMediaFavorite(row: MediaFavoriteRow): KeysetKey {
  return { sortAt: row.createdAt, mediaId: row.mediaId };
}

function mediaNextCursorFor(
  rows: readonly MediaFavoriteRow[],
  limit: number,
  identity: { readonly householdId: string; readonly profileId: string },
): string | null {
  if (rows.length < limit) {
    return null;
  }
  const last = rows[rows.length - 1];
  if (last === undefined) {
    return null;
  }
  const key = keyOfMediaFavorite(last);
  const payload: PersonalCursorPayload = {
    type: 'favorites',
    householdId: identity.householdId,
    profileId: identity.profileId,
    sortAt: key.sortAt,
    mediaId: key.mediaId,
  };
  return encodePersonalCursor(payload);
}

/** GET /me/favorites/media:返回当前 Profile 收藏的媒体列表(按 created_at DESC 排序) */
export function listFavoriteMedia(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly cursor?: string;
  readonly limit: number;
}): FavoriteMediaPage {
  const identity = { householdId: input.householdId, profileId: input.profileId };
  const store = personalDataStore();
  let anchor: KeysetAnchor | null = null;
  if (input.cursor !== undefined) {
    const payload = decodePersonalCursor(input.cursor, { type: 'favorites', ...identity });
    anchor = { sortAt: payload.sortAt, mediaId: payload.mediaId };
  }
  const rows = store.listMediaFavoriteRowsAfter(identity.householdId, identity.profileId, anchor, input.limit);
  if (rows.length === 0) {
    return { items: [], nextCursor: null };
  }

  const mediaIds = rows.map((row) => row.mediaId);
  const mediaRows = store.listMediaRowsByIds(identity.householdId, mediaIds);
  const mediaById = new Map<string, MediaItemRow>(mediaRows.map((row) => [row.id, row] as const));
  const availableIds = loadAvailableMediaIdSet(identity.householdId);

  const items = rows.map((row) => {
    const media = mediaById.get(row.mediaId);
    return {
      mediaId: row.mediaId,
      type: media?.type ?? 'unknown',
      title: media?.title ?? '',
      posterRef: media?.posterRef ?? null,
      createdAt: row.createdAt,
      available: availableIds.has(row.mediaId),
    } satisfies FavoriteMediaItem;
  });
  return { items, nextCursor: mediaNextCursorFor(rows, input.limit, identity) };
}

/**
 * PUT /me/favorites/media/:mediaId:幂等收藏。
 * - 不存在/跨家庭 → 404 MEDIA_NOT_FOUND;
 * - INSERT OR IGNORE:重复 PUT 不更新 created_at。
 */
export function addFavoriteMedia(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly mediaId: string;
  readonly at?: string;
}): void {
  const store = personalDataStore();
  const media = store.findMediaIdAndType(input.householdId, input.mediaId);
  if (media === undefined) {
    throw createDomainError('MEDIA_NOT_FOUND');
  }
  const createdAt = input.at ?? new Date().toISOString();
  store.insertMediaFavoriteRow(input.householdId, input.profileId, input.mediaId, createdAt);
}

/**
 * DELETE /me/favorites/media/:mediaId:幂等取消。
 * 已不存在仍 204;不校验可用性/类型,仅按主键删除。
 */
export function removeFavoriteMedia(input: {
  readonly householdId: string;
  readonly profileId: string;
  readonly mediaId: string;
}): void {
  personalDataStore().deleteMediaFavoriteRow(input.householdId, input.profileId, input.mediaId);
}
