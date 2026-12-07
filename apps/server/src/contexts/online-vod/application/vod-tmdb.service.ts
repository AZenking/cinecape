/**
 * Phase 2A: VOD TMDB 发现服务 —— 封装 TmdbClient 并提供 TTL 缓存 + 图片代理引用。
 *
 * 设计约束:
 * - 内存 TTL 缓存(10 分钟)避免每次请求触发 TMDB 限流;
 * - 绝不向浏览器泄露外网 TMDB 图片直链,posterRef 为内部代理路径;
 * - TmdbClient 未启用时优雅降级(返回 tmdbUnavailable=true,不抛 500)。
 */
import type { TmdbClient, TmdbDiscoverTitle, TmdbDiscoverPage, TmdbGenre } from '@contexts/epg/infrastructure/tmdb.client';

/* ------------------------------------------------------------------ */
/* DTO(公共面下游消费)                                                  */
/* ------------------------------------------------------------------ */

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

export interface DiscoverPageDto {
  readonly tmdbUnavailable: boolean;
  readonly items: readonly DiscoverTitleDto[];
  readonly genres: ReadonlyArray<{ readonly id: number; readonly name: string }>;
  readonly page: number;
  readonly totalPages: number;
}

/* ------------------------------------------------------------------ */
/* TTL 缓存                                                             */
/* ------------------------------------------------------------------ */

const CACHE_TTL_MS = 10 * 60_000; // 10 分钟

interface CacheEntry<T> {
  readonly data: T;
  readonly expiresAt: number;
}

/* ------------------------------------------------------------------ */
/* 服务构造                                                             */
/* ------------------------------------------------------------------ */

function yearOf(releaseDate: string | null): string | null {
  if (releaseDate === null) return null;
  const match = /^\d{4}/.exec(releaseDate);
  return match !== null ? match[0] : null;
}

function posterRefFor(posterPath: string | null): string | null {
  if (posterPath === null) return null;
  return `tmdb:${posterPath.replace(/^\//, '')}`;
}

function toDiscoverDto(item: TmdbDiscoverTitle): DiscoverTitleDto {
  return {
    tmdbId: item.id,
    mediaType: item.mediaType,
    title: item.title,
    originalTitle: item.originalTitle,
    overview: item.overview,
    year: yearOf(item.releaseDate),
    rating: item.voteAverage,
    posterRef: posterRefFor(item.posterPath),
    genreIds: item.genreIds,
  };
}

export interface VodTmdbService {
  discover(params: {
    category: 'trending' | 'popular' | 'top_rated' | 'discover';
    mediaType: 'movie' | 'tv';
    genre?: number;
    page?: number;
  }): Promise<DiscoverPageDto>;
}

export function createVodTmdbService(tmdbClient: TmdbClient): VodTmdbService {
  const cache = new Map<string, CacheEntry<unknown>>();

  function getCached<T>(key: string): T | null {
    const entry = cache.get(key) as CacheEntry<T> | undefined;
    if (entry === undefined) return null;
    if (Date.now() >= entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    return entry.data;
  }

  function setCache<T>(key: string, data: T): void {
    cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  }

  async function discover(params: {
    category: 'trending' | 'popular' | 'top_rated' | 'discover';
    mediaType: 'movie' | 'tv';
    genre?: number;
    page?: number;
  }): Promise<DiscoverPageDto> {
    if (!tmdbClient.isEnabled()) {
      return { tmdbUnavailable: true, items: [], genres: [], page: params.page ?? 1, totalPages: 0 };
    }

    const page = params.page ?? 1;
    const genreKey = params.genre !== undefined ? `:g${params.genre}` : '';
    const cacheKey = `disc:${params.category}:${params.mediaType}${genreKey}:p${page}`;

    const cached = getCached<DiscoverPageDto>(cacheKey);
    if (cached !== null) return cached;

    try {
      let items: readonly TmdbDiscoverTitle[];
      let totalPages: number;

      switch (params.category) {
        case 'trending': {
          items = await tmdbClient.trending(params.mediaType, 'week');
          totalPages = 1;
          break;
        }
        case 'popular': {
          const result = await tmdbClient.popular(params.mediaType, page);
          items = result.items;
          totalPages = result.totalPages;
          break;
        }
        case 'top_rated': {
          const result = await tmdbClient.topRated(params.mediaType, page);
          items = result.items;
          totalPages = result.totalPages;
          break;
        }
        case 'discover': {
          const result = await tmdbClient.discover(params.mediaType, { genre: params.genre, page });
          items = result.items;
          totalPages = result.totalPages;
          break;
        }
        default:
          items = [];
          totalPages = 0;
      }

      // 风格列表从缓存获取(跨 category 共享)
      const genresCacheKey = `genres:${params.mediaType}`;
      let genres = getCached<readonly TmdbGenre[]>(genresCacheKey);
      if (genres === null) {
        try {
          genres = await tmdbClient.genres(params.mediaType);
        } catch {
          genres = [];
        }
        setCache(genresCacheKey, genres);
      }

      const dto: DiscoverPageDto = {
        tmdbUnavailable: false,
        items: items.map(toDiscoverDto),
        genres: genres.map((g) => ({ id: g.id, name: g.name })),
        page,
        totalPages,
      };
      setCache(cacheKey, dto);
      return dto;
    } catch (error) {
      // TMDB 故障不抛 500,降级为空列表
      return { tmdbUnavailable: true, items: [], genres: [], page, totalPages: 0 };
    }
  }

  return { discover };
}