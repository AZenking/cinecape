/**
 * Phase 2A/2B 前端数据层 hooks——media-favorites / vod-favorites / vod-discover / global-search。
 *
 * 设计约束:
 * - 个人键必须携带 profileId(FR-021),未选档 enabled=false 零请求;
 * - 乐观更新对有列表的 mutation 走数据层 optimistic.apply 改写共享缓存;
 * - 公共域请求经 publicFetch(credentials:'omit'),个人域经 privateFetch;
 * - 错误一律经 formatApiError 映射链,不暴露原始报文。
 */
import { useMemo } from 'react';
import type { ChannelPageDto, PublicMediaPageDto, Vod } from '@hmp/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useAppMutation, useAppQuery } from './hooks';
import { queryKeys } from './keys';
import { formatApiError } from './error';
import { privateFetch, publicFetch } from '../fetch';

/* ------------------------------------------------------------------ */
/* 类型定义                                                              */
/* ------------------------------------------------------------------ */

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

export interface VodFavoriteResult {
  readonly mediaId: string;
  readonly favorited: true;
}

export interface DiscoverTitleDto {
  readonly tmdbId: number;
  readonly mediaType: 'movie' | 'tv';
  readonly title: string;
  readonly originalTitle: string | null;
  readonly overview: string;
  readonly year: string | null;
  readonly rating: number | null;
  readonly posterRef: string | null;
  readonly genreIds: readonly number[];
}

export interface DiscoverGenre {
  readonly id: number;
  readonly name: string;
}

export interface DiscoverPageDto {
  readonly tmdbUnavailable: boolean;
  readonly items: readonly DiscoverTitleDto[];
  readonly genres: readonly DiscoverGenre[];
  readonly page: number;
  readonly totalPages: number;
}

/* ------------------------------------------------------------------ */
/* Media Favorites                                                       */
/* ------------------------------------------------------------------ */

export function useMediaFavoritesQuery(
  profileId: string | null,
  options: { readonly limit?: number; readonly cursor?: string } = {},
) {
  return useAppQuery<FavoriteMediaPage>({
    domain: 'profile',
    queryKey: queryKeys.profile(profileId ?? '').mediaFavorites(options.cursor ?? null),
    queryFn: ({ signal }) =>
      privateFetch<FavoriteMediaPage>('/me/favorites/media', {
        query: {
          limit: options.limit ?? 20,
          ...(options.cursor ? { cursor: options.cursor } : {}),
        },
        signal,
      }),
    enabled: profileId !== null,
  });
}

export function useMediaFavoriteState(profileId: string | null, mediaId: string | null): boolean {
  const { data } = useMediaFavoritesQuery(profileId, { limit: 100 });
  return useMemo(() => {
    if (mediaId === null || data === undefined) return false;
    return data.items.some((item) => item.mediaId === mediaId);
  }, [data, mediaId]);
}

export function useMediaFavoriteToggleMutation(profileId: string | null) {
  return useAppMutation<{ mediaId: string; favorited: boolean }, void>({
    domain: 'profile',
    feedback: 'confirmed',
    mutationFn: (vars) => {
      if (vars.favorited) {
        return privateFetch(`/me/favorites/media/${encodeURIComponent(vars.mediaId)}`, {
          method: 'PUT',
          body: {},
        }).then(() => undefined);
      }
      return privateFetch(`/me/favorites/media/${encodeURIComponent(vars.mediaId)}`, {
        method: 'DELETE',
      }).then(() => undefined);
    },
    invalidate: profileId !== null ? [queryKeys.profile(profileId).mediaFavorites(null)] : [],
    onToast: () => undefined,
  });
}

/* ------------------------------------------------------------------ */
/* VOD Favorites                                                         */
/* ------------------------------------------------------------------ */

export function useVodFavoriteMutation() {
  const queryClient = useQueryClient();

  return useAppMutation<{ titleRef: string; operationKey?: string }, VodFavoriteResult>({
    domain: 'profile',
    feedback: 'confirmed',
    mutationFn: (vars) =>
      privateFetch<VodFavoriteResult>('/vod/favorites', {
        method: 'POST',
        body: {
          titleRef: vars.titleRef,
          ...(vars.operationKey ? { operationKey: vars.operationKey } : {}),
        },
      }),
    onToast: () => undefined,
  });
}

/* ------------------------------------------------------------------ */
/* VOD Discover                                                          */
/* ------------------------------------------------------------------ */

export interface DiscoverParams {
  readonly category: 'trending' | 'popular' | 'top_rated' | 'discover';
  readonly mediaType: 'movie' | 'tv';
  readonly genre?: number;
  readonly page?: number;
}

export function useDiscoverQuery(params: DiscoverParams) {
  return useAppQuery<DiscoverPageDto>({
    domain: 'public',
    queryKey: queryKeys.public.discover(params),
    queryFn: ({ signal }) =>
      publicFetch<DiscoverPageDto>('/public/vod/discover', {
        query: {
          category: params.category,
          mediaType: params.mediaType,
          ...(params.genre !== undefined ? { genre: params.genre } : {}),
          ...(params.page !== undefined && params.page > 1 ? { page: params.page } : {}),
        },
        signal,
      }),
    staleTime: 5 * 60_000, // 5min TTL 与后端缓存对齐
  });
}

/* ------------------------------------------------------------------ */
/* Global Search                                                          */
/* ------------------------------------------------------------------ */

const GLOBAL_SEARCH_PAGE_SIZE = 5;
type VodSearchPage = Vod.components['schemas']['SearchPage'];

export function useGlobalSearch(query: string) {
  const trimmed = query.trim().slice(0, 100);
  const enabled = trimmed.length > 0;

  const catalogQuery = useAppQuery<PublicMediaPageDto>({
    domain: 'public',
    queryKey: queryKeys.public.catalogSearch(trimmed),
    queryFn: ({ signal }) =>
      publicFetch('/public/media', {
        query: { q: trimmed, pageSize: GLOBAL_SEARCH_PAGE_SIZE },
        signal,
      }),
    enabled,
  });

  const vodQuery = useAppQuery<VodSearchPage>({
    domain: 'public',
    queryKey: queryKeys.public.vodSearch(enabled ? { q: trimmed } : null),
    queryFn: ({ signal }) => publicFetch('/public/vod/search', { query: { q: trimmed }, signal }),
    enabled,
  });

  const liveQuery = useAppQuery<ChannelPageDto>({
    domain: 'public',
    queryKey: queryKeys.public.liveSearch(trimmed),
    queryFn: ({ signal }) =>
      publicFetch('/public/live/channels', {
        query: { section: 'all', q: trimmed, pageSize: GLOBAL_SEARCH_PAGE_SIZE },
        signal,
      }),
    enabled,
  });

  return {
    catalog: {
      items: catalogQuery.data?.items.slice(0, GLOBAL_SEARCH_PAGE_SIZE) ?? [],
      error: catalogQuery.isError ? formatApiError(catalogQuery.error) : null,
    },
    vod: {
      items: vodQuery.data?.items ?? [],
      error: vodQuery.isError ? formatApiError(vodQuery.error) : null,
    },
    live: {
      items: liveQuery.data?.items.slice(0, GLOBAL_SEARCH_PAGE_SIZE) ?? [],
      error: liveQuery.isError ? formatApiError(liveQuery.error) : null,
    },
    isSearching: enabled && (catalogQuery.isPending || vodQuery.isPending || liveQuery.isPending),
  };
}
