/**
 * Phase 1A 前端数据层 hooks——quick-start / vod-preferences / catalog playability。
 *
 * 约束(arag contracts/data-access.md / query-keys.md):
 * - 个人键必须携带 profileId(经 session 注入),禁用裸资源路径作个人键;
 * - 游客/未选档(profileId === null)时 enabled 关闭,绝不对 /me 端点发请求;
 * - 变更不自动重试;错误态 UI 经 formatApiError 映射。
 */
import { useMemo } from 'react';
import { useAppMutation, useAppQuery } from './hooks';
import { queryKeys } from './keys';
import { privateFetch } from '../fetch';

/* ------------------------------------------------------------------ */
/* 类型定义                                                              */
/* ------------------------------------------------------------------ */

export interface QuickStartEntry {
  type: 'channel' | 'category' | 'media';
  id: string;
  label: string;
  posterRef?: string | null;
}

export interface QuickStartSnapshot {
  entries: QuickStartEntry[];
  version: number;
  updatedAt: string;
}

export interface VodPreferencesSnapshot {
  autoplayNext: boolean;
  switchCarryPosition: boolean;
  switchSilentMode: boolean;
  version: number;
}

export interface PlayabilityItem {
  mediaId: string;
  isPlayable: boolean;
  reason?: string;
}

export interface PlayabilityResult {
  items: PlayabilityItem[];
}

/* ------------------------------------------------------------------ */
/* Quick-Start                                                          */
/* ------------------------------------------------------------------ */

export function useQuickStartQuery(profileId: string | null) {
  return useAppQuery<QuickStartSnapshot>({
    domain: 'profile',
    queryKey: profileId !== null ? queryKeys.profile(profileId).quickStart() : (['profile', null] as const),
    queryFn: ({ signal }) =>
      privateFetch<QuickStartSnapshot>('/me/quick-start', { signal }),
    enabled: profileId !== null,
  });
}

export function useQuickStartMutation(profileId: string | null) {
  return useAppMutation<
    { entries: QuickStartEntry[]; expectedVersion: number },
    QuickStartSnapshot
  >({
    mutationFn: async (body) =>
      privateFetch<QuickStartSnapshot>('/me/quick-start', {
        method: 'PUT',
        body,
      }),
    domain: 'profile',
    feedback: 'confirmed',
    invalidate:
      profileId !== null ? [queryKeys.profile(profileId).quickStart()] : [],
  });
}

/* ------------------------------------------------------------------ */
/* VOD Preferences(含 switchSilentMode)                                  */
/* ------------------------------------------------------------------ */

export function useVodPreferencesQuery(profileId: string | null) {
  return useAppQuery<VodPreferencesSnapshot>({
    domain: 'profile',
    queryKey:
      profileId !== null
        ? queryKeys.profile(profileId).vodPreferences()
        : (['profile', null] as const),
    queryFn: ({ signal }) =>
      privateFetch<VodPreferencesSnapshot>('/me/vod/preferences', { signal }),
    enabled: profileId !== null,
  });
}

export function useVodPreferencesMutation(profileId: string | null) {
  return useAppMutation<
    {
      expectedVersion: number;
      autoplayNext?: boolean | null;
      switchCarryPosition?: boolean | null;
      switchSilentMode?: boolean | null;
      operationKey: string;
    },
    VodPreferencesSnapshot
  >({
    mutationFn: async (body) =>
      privateFetch<VodPreferencesSnapshot>('/me/vod/preferences', {
        method: 'PATCH',
        body,
      }),
    domain: 'profile',
    feedback: 'confirmed',
    invalidate:
      profileId !== null
        ? [queryKeys.profile(profileId).vodPreferences()]
        : [],
  });
}

/* ------------------------------------------------------------------ */
/* Catalog Playability                                                   */
/* ------------------------------------------------------------------ */

export function useCatalogPlayabilityQuery(
  profileId: string | null,
  mediaIds: readonly string[],
) {
  const uniqueIds = useMemo(() => [...new Set(mediaIds)], [mediaIds]);
  const enabled = profileId !== null && uniqueIds.length > 0;
  return useAppQuery<PlayabilityResult>({
    domain: 'profile',
    queryKey:
      enabled
        ? queryKeys.profile(profileId!).playability(uniqueIds)
        : (['profile', null] as const),
    queryFn: ({ signal }) =>
      privateFetch<PlayabilityResult>('/me/catalog/playability', {
        query: { mediaIds: uniqueIds.join(',') },
        signal,
      }),
    enabled,
  });
}