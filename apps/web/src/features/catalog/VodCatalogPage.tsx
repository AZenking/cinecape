import { useEffect, useRef, useState, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, Chip, Input, Label, TextField, Skeleton } from '@heroui/react';
import type { PublicMediaPageDto } from '@hmp/shared';
import { useAppQuery } from '../../shared/query/hooks';
import { queryKeys, type CatalogFilters } from '../../shared/query/keys';
import { formatApiError } from '../../shared/query/error';
import { publicFetch } from '../../shared/fetch';
import {
  EmptyCatalogState,
  LoadingSpinner,
  MediaGridSkeleton,
  NoMatchState,
  RetryableAlert,
} from '../../shared/ui';
import { OnlineSearchSection } from './online-search-section';
import { useSession } from '../../app/session-provider';
import { useCatalogPlayabilityQuery } from '../../shared/query/phase1a-hooks';
import { useDiscoverQuery } from '../../shared/query/phase2a-hooks';
import type { DiscoverTitleDto } from '../../shared/query/phase2a-hooks';

/**
 * 点播入口页(T028 基础目录;010 T033 扩展媒体库/在线搜索切换,US1;
 * T023 迁移:006 统一数据层;contracts/ui.md §1/§2、spec.md US1 场景4/5)。
 *
 * 010 ui.md §1:/vod 为「媒体库/在线搜索切换」,URL 保留 mode/q/searchId/cursor:
 * - 缺省(无 mode 键)= 媒体库:q/type/page 全部写入 URL 查询参数(FR-045),
 *   组件状态唯一来源是 URL,详情返回或登录取消后按原 URL 恢复原搜索、筛选与
 *   页码,不重置回第一页;
 * - `?mode=online` = 在线搜索:整页交给 OnlineSearchSection(mode/q/searchId/
 *   cursor 驱动,零个人请求);两模式各自独立取数,互不夹带;
 * - 库内搜索/筛选变更翻回第一页(page 键省略即第一页);翻页保留 q/type;
 * - 数据取数经 useAppQuery(public 域;signal 透传/缓存/后台刷新由数据层承担),
 *   键取自 queryKeys.public.catalog 工厂——筛选条件对象置于键末位(可序列化,
 *   同参同键、异参异键);`type` 为工厂 CatalogFilters 字段子集之外的页面级筛选,
 *   以交叉类型并入键参数(扩工厂属契约变更,归数据层任务);
 * - 三态区分(FR-004):加载中(role=status)/成功空结果(暂无内容 vs 无匹配)/
 *   失败可重试(role=alert + 重试按钮,文案经 formatApiError 映射链,错误不只靠颜色);
 *   换页/换筛选时维持旧行为:整页骨架,不保留上一页内容(未启用 keepPreviousData);
 * - 数据一律 publicFetch(credentials:'omit'),公共投影与身份无关;
 * - 沿用基础目录交互:不新增推荐算法、专题、剧集编排或独立视觉方案(FR-046)。
 */

/** 类型筛选选项(value='' = 不筛选) */
const TYPE_FILTERS = [
  { value: '', label: '全部' },
  { value: 'movie', label: '影片' },
  { value: 'series', label: '剧集' },
  { value: 'episode', label: '单集' },
  { value: 'video', label: '视频' },
  { value: 'channel', label: '频道' },
] as const;

const MEDIA_TYPE_LABELS: Record<string, string> = {
  channel: '频道',
  movie: '影片',
  series: '剧集',
  episode: '单集',
  video: '视频',
};

/** 从 URL 读取的库内目录条件(第一页省略 page 键;空 q/type 省略键) */
interface CatalogParams {
  q: string;
  type: string;
  page: number;
}

function parseParams(searchParams: URLSearchParams): CatalogParams {
  const rawPage = Number.parseInt(searchParams.get('page') ?? '1', 10);
  return {
    q: searchParams.get('q') ?? '',
    type: searchParams.get('type') ?? '',
    page: Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1,
  };
}

/** 媒体库/在线搜索/发现切换(Phase 2B:新增发现) */
function ModeSwitch({ online, discover }: { online: boolean; discover: boolean }): ReactNode {
  const navigate = useNavigate();
  return (
    <div role="group" aria-label="浏览模式" className="flex flex-wrap items-center gap-1">
      <Button
        size="sm"
        variant={!online && !discover ? 'primary' : 'ghost'}
        aria-pressed={!online && !discover}
        onPress={() => { void navigate('/vod'); }}
      >
        媒体库
      </Button>
      <Button
        size="sm"
        variant={online ? 'primary' : 'ghost'}
        aria-pressed={online}
        onPress={() => { void navigate('/vod?mode=online'); }}
      >
        在线搜索
      </Button>
      <Button
        size="sm"
        variant={discover ? 'primary' : 'ghost'}
        aria-pressed={discover}
        onPress={() => { void navigate('/vod?mode=discover'); }}
      >
        发现
      </Button>
    </div>
  );
}

export function VodCatalogPage(): ReactNode {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const isOnline = searchParams.get('mode') === 'online';
  const isDiscover = searchParams.get('mode') === 'discover';
  const params = parseParams(searchParams);

  // Phase 2B:发现流状态
  const [discoverCategory, setDiscoverCategory] = useState<'trending' | 'popular' | 'top_rated' | 'discover'>('trending');
  const [discoverMediaType, setDiscoverMediaType] = useState<'movie' | 'tv'>('tv');
  const [discoverGenre, setDiscoverGenre] = useState<number | undefined>(undefined);
  const [discoverPage, setDiscoverPage] = useState(1);

  // 搜索输入草稿:受控于本地,提交时才写入 URL(避免每键一次请求)
  const [draft, setDraft] = useState(params.q);
  const lastUrlQ = useRef(params.q);
  useEffect(() => {
    if (lastUrlQ.current !== params.q) {
      lastUrlQ.current = params.q;
      setDraft(params.q);
    }
  }, [params.q]);

  // 目录查询:唯一事实源是 URL 条件;键随条件变化 → 数据层自动重取并取消在途旧请求
  const catalogFilters: CatalogFilters = {
    search: params.q || undefined,
    type: params.type || undefined,
    page: params.page,
  };
  const catalogQuery = useAppQuery<PublicMediaPageDto>({
    domain: 'public',
    queryKey: queryKeys.public.catalog(catalogFilters),
    queryFn: ({ signal }) =>
      publicFetch<PublicMediaPageDto>('/public/media', {
        query: {
          q: params.q || undefined,
          type: params.type || undefined,
          page: params.page,
        },
        signal,
      }),
    // 在线模式整页交给 OnlineSearchSection,库内目录不取数(两模式互不夹带)
    enabled: !isOnline && !isDiscover,
  });
  const { data: pageData, isPending, isError, error, refetch } = catalogQuery;

  // Phase 2B:发现流查询(仅 discover 模式启用)
  const discoverQuery = useDiscoverQuery({
    category: discoverCategory,
    mediaType: discoverMediaType,
    genre: discoverGenre,
    page: discoverPage,
  });
  const discoverData = isDiscover ? discoverQuery.data : undefined;

  // Phase 1A 目录可播性:仅已选 Profile 时查询;游客/未选档零请求
  const session = useSession();
  const profileId =
    session.status === 'authenticated'
      ? (session.session?.activeProfile?.id ?? null)
      : null;
  const mediaIds = useMemo(
    () => (pageData?.items ?? []).map((m) => m.id),
    [pageData?.items],
  );
  const playabilityQuery = useCatalogPlayabilityQuery(profileId, mediaIds);
  const playabilityMap = useMemo(() => {
    if (!playabilityQuery.data) return new Map<string, boolean>();
    const map = new Map<string, boolean>();
    for (const item of playabilityQuery.data.items) {
      map.set(item.mediaId, item.isPlayable);
    }
    return map;
  }, [playabilityQuery.data]);

  /** 写 URL:保持其余键;显式给值;page<=1 省略键 */
  function updateParams(next: Partial<CatalogParams>): void {
    const merged = new URLSearchParams(searchParams);
    if (next.q !== undefined) {
      if (next.q) {
        merged.set('q', next.q);
      } else {
        merged.delete('q');
      }
      merged.delete('page'); // 新搜索/新筛选从第一页开始
    }
    if (next.type !== undefined) {
      if (next.type) {
        merged.set('type', next.type);
      } else {
        merged.delete('type');
      }
      merged.delete('page');
    }
    if (next.page !== undefined) {
      if (next.page > 1) {
        merged.set('page', String(next.page));
      } else {
        merged.delete('page');
      }
    }
    setSearchParams(merged);
  }

  // 搜索提交:Enter(form onSubmit)与按钮(onPress)共用同一处理;
  // RAC Button 不依赖原生 type=submit 行为,显式 onPress 保证点击路径可用
  function submitSearch(): void {
    updateParams({ q: draft.trim(), page: 1 });
  }

  // 010 T033:?mode=online 整页渲染在线搜索区(URL 驱动,零个人请求)
  if (isOnline) {
    return (
      <section className="flex flex-col gap-5">
        <header className="flex flex-col gap-3">
          <h1 className="text-xl font-semibold text-foreground">在线搜索</h1>
          <ModeSwitch online discover={false} />
        </header>
        <OnlineSearchSection />
      </section>
    );
  }

  // Phase 2B:?mode=discover 渲染 TMDB 发现流
  if (isDiscover) {
    const categoryLabels: Record<string, string> = { trending: '热门趋势', popular: '热门', top_rated: '高分' };
    const genreChips = discoverData?.genres ?? [];
    const items = discoverData?.items ?? [];
    const tmdbUnavailable = discoverData?.tmdbUnavailable ?? false;
    const isDiscovering = discoverQuery.isPending;

    return (
      <section className="flex flex-col gap-5">
        <header className="flex flex-col gap-3">
          <h1 className="text-xl font-semibold text-foreground">发现</h1>
          <ModeSwitch online={false} discover />
        </header>

        {/* 分类/类型切换 */}
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="发现分类" className="flex flex-wrap items-center gap-1">
            {(Object.keys(categoryLabels) as Array<'trending' | 'popular' | 'top_rated'>).map((cat) => (
              <Button
                key={cat}
                size="sm"
                variant={discoverCategory === cat ? 'primary' : 'ghost'}
                aria-pressed={discoverCategory === cat}
                onPress={() => { setDiscoverCategory(cat); setDiscoverPage(1); }}
              >
                {categoryLabels[cat]}
              </Button>
            ))}
          </div>
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-border/40" />
          <div role="group" aria-label="媒体类型" className="flex items-center gap-1">
            <Button
              size="sm"
              variant={discoverMediaType === 'tv' ? 'primary' : 'ghost'}
              aria-pressed={discoverMediaType === 'tv'}
              onPress={() => { setDiscoverMediaType('tv'); setDiscoverPage(1); setDiscoverGenre(undefined); }}
            >
              剧集
            </Button>
            <Button
              size="sm"
              variant={discoverMediaType === 'movie' ? 'primary' : 'ghost'}
              aria-pressed={discoverMediaType === 'movie'}
              onPress={() => { setDiscoverMediaType('movie'); setDiscoverPage(1); setDiscoverGenre(undefined); }}
            >
              电影
            </Button>
          </div>
        </div>

        {/* 风格筛选 */}
        {genreChips.length > 0 ? (
          <div role="group" aria-label="风格筛选" className="flex flex-wrap items-center gap-1">
            {genreChips.map((genre) => (
              <Button
                key={genre.id}
                size="sm"
                variant={discoverGenre === genre.id ? 'primary' : 'ghost'}
                onPress={() => {
                  setDiscoverGenre(discoverGenre === genre.id ? undefined : genre.id);
                  setDiscoverPage(1);
                }}
              >
                {genre.name}
              </Button>
            ))}
          </div>
        ) : null}

        {/* 优雅降级:无 TMDB Key */}
        {tmdbUnavailable && !isDiscovering ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-border/50 bg-surface p-8 text-center">
            <p className="text-lg font-semibold text-foreground">发现流暂不可用</p>
            <p className="max-w-md text-sm text-muted">
              配置 TMDB API Key 后即可启用发现流，浏览热门趋势、高分影片与分类推荐。
            </p>
          </div>
        ) : null}

        {/* 加载态 */}
        {isDiscovering ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">正在加载…</p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-[2/3] w-full rounded-lg" />
              ))}
            </div>
          </div>
        ) : null}

        {/* 卡片流 */}
        {!tmdbUnavailable && !isDiscovering && items.length > 0 ? (
          <>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((item: DiscoverTitleDto) => (
                <li key={`${item.mediaType}-${item.tmdbId}`}>
                  <button
                    type="button"
                    onClick={() => {
                      void navigate(`/vod?mode=online&q=${encodeURIComponent(item.title)}`);
                    }}
                    className="group flex w-full flex-col gap-2 rounded-lg border border-border bg-surface p-3 text-left transition-colors hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    <div className="flex aspect-[2/3] w-full items-center justify-center rounded bg-surface-secondary text-xs text-muted">
                      {item.posterRef !== null ? '海报' : '无海报'}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="truncate text-sm font-medium text-foreground group-hover:underline">
                        {item.title}
                      </span>
                      <span className="text-2xs text-muted">
                        {item.year ?? ''}
                        {item.rating !== null ? ` · ★ ${item.rating.toFixed(1)}` : ''}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>

            {/* 分页 */}
            <nav aria-label="分页" className="flex items-center justify-center gap-3">
              <Button
                size="sm"
                variant="outline"
                isDisabled={discoverPage <= 1 || discoverQuery.isPending}
                onPress={() => setDiscoverPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </Button>
              <span aria-live="polite" className="text-sm text-muted">
                第 {discoverPage} / {Math.max(1, discoverData?.totalPages ?? 1)} 页
              </span>
              <Button
                size="sm"
                variant="outline"
                isDisabled={discoverPage >= (discoverData?.totalPages ?? 1) || discoverQuery.isPending}
                onPress={() => setDiscoverPage((p) => p + 1)}
              >
                下一页
              </Button>
            </nav>
          </>
        ) : !tmdbUnavailable && !isDiscovering && items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">暂无发现内容</p>
        ) : null}
      </section>
    );
  }

  const total = pageData?.total ?? 0;
  const pageSize = pageData?.pageSize ?? 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasFilters = params.q !== '' || params.type !== '';

  return (
    <section className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold text-foreground">点播</h1>
        <div className="flex flex-wrap items-end gap-3">
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch();
            }}
          >
            {/* RAC 受控值/变更在 TextField 根(onChange 收 string);Input 只承载外观 */}
            <TextField className="w-64" value={draft} onChange={setDraft}>
              <Label>搜索点播</Label>
              <Input placeholder="按标题搜索" autoComplete="off" />
            </TextField>
            <Button variant="secondary" size="sm" onPress={submitSearch}>
              搜索
            </Button>
          </form>
          <div role="group" aria-label="类型筛选" className="flex flex-wrap items-center gap-1">
            {TYPE_FILTERS.map((filter) => {
              const active = params.type === filter.value;
              return (
                <Button
                  key={filter.value}
                  size="sm"
                  variant={active ? 'primary' : 'ghost'}
                  aria-pressed={active}
                  onPress={() => {
                    updateParams({ type: filter.value, page: 1 });
                  }}
                >
                  {filter.label}
                </Button>
              );
            })}
          </div>
          <ModeSwitch online={false} discover={false} />
        </div>
      </header>

      {isPending ? (
        <>
          <LoadingSpinner />
          <MediaGridSkeleton />
        </>
      ) : null}

      {isError ? (
        <RetryableAlert
          title="目录加载失败"
          description={formatApiError(error)}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : null}

      {!isPending && !isError && pageData !== undefined && total === 0 ? (
        hasFilters ? (
          <NoMatchState />
        ) : (
          <EmptyCatalogState />
        )
      ) : null}

      {!isPending && !isError && pageData !== undefined && total > 0 ? (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {pageData.items.map((media) => {
                const playable = playabilityMap.get(media.id);
                return (
              <li key={media.id}>
                <Link
                  to={`/media/${media.id}`}
                  className="group flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  {/* posterRef 仅同源资源或 null:当前为 null 时渲染占位,不渲染任何外部地址 */}
                  <div className="flex aspect-video w-full items-center justify-center rounded bg-surface-secondary text-xs text-muted">
                    {media.posterRef === null ? '无海报' : ''}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground group-hover:underline">
                      {media.title}
                    </span>
                    {/* Phase 1A 可播/受限角标:仅已选 Profile 时显示;游客/未选档不渲染 */}
                    {profileId !== null && playable !== undefined ? (
                      <Chip
                        size="sm"
                        color={playable ? 'success' : 'default'}
                        variant="soft"
                        data-testid={playable ? 'playability-playable' : 'playability-restricted'}
                      >
                        {playable ? '可播' : '受限'}
                      </Chip>
                    ) : null}
                  </div>
                  <span className="text-sm text-muted">
                    {MEDIA_TYPE_LABELS[media.type] ?? media.type}
                    {media.contentLevel !== null ? ` · ${media.contentLevel}` : ''}
                  </span>
                </Link>
              </li>
                );
              })}
          </ul>
          <nav aria-label="分页" className="flex items-center justify-center gap-3">
            <Button
              size="sm"
              variant="outline"
              isDisabled={params.page <= 1}
              onPress={() => {
                updateParams({ page: params.page - 1 });
              }}
            >
              上一页
            </Button>
            <span aria-live="polite" className="text-sm text-muted">
              第 {params.page} / {totalPages} 页 · 共 {total} 项
            </span>
            <Button
              size="sm"
              variant="outline"
              isDisabled={params.page >= totalPages}
              onPress={() => {
                updateParams({ page: params.page + 1 });
              }}
            >
              下一页
            </Button>
          </nav>
        </>
      ) : null}
    </section>
  );
}
