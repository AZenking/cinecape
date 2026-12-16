import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { SearchField } from 'react-aria-components';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputGroup } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { ScrollShadow } from '@/components/ui/scroll-shadow';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ChevronLeft, ChevronRight, LayoutGrid, List, Search, X } from 'lucide-react';
import { keepPreviousData } from '../../../shared/query/hooks';
import { queryKeys } from '../../../shared/query/keys';
import { fetchLiveChannels, fetchLiveGroups, type LiveChannelQuery } from '../live-api';
import { PlayButton } from '../../playback/use-play-action';
import { useOpenProgramme } from '../../shared-programme/use-open-programme';
import { useLiveRefresh } from '../hooks/use-live-refresh';
import { useLiveSection } from '../hooks/use-live-sections';
import { SectionFrame } from '../components/SectionFrame';
import { ChannelTile } from '../components/ChannelTile';
import { GuestActionNotice } from '../components/GuestActionNotice';

/**
 * 分类平铺网格页(015 T019;Screen 2、FR-004 分类深入检索,ui-layout.md §2 线框、
 * routing-and-url-state.md §2.2 URL 参数契约、api-reuse.md §1/§2.3):
 * - 顶部「Live 频道库」+ 横向分类 Tabs:首 Tab 固定「全部」(前端伪分组 key='all',
 *   服务端不提供「全部」组) + fetchLiveGroups 的 {key,label} 清单;URL ?group= 缺省/非法
 *   回退 'all'(分组清单就绪后裁决;就绪前按 URL 原值取数——Screen 1 行尾入口只携带合法键);
 * - 搜索框(RAC SearchField + ui/input 样式)300ms 客户端防抖(api-reuse §2.3)后写 URL ?q=
 *   并触发查询,清除按钮提供一键清空(US3 验收 3);
 * - ?view 轻量视图切换('grid' 缺省多列网格 | 'list' 紧凑列表;lucide LayoutGrid/List 图标
 *   ToggleGroup(single 选择 = radiogroup/radio 语义),契约允许,routing §2.2 view 参数):
 *   缺省态不带参数(地址整洁,
 *   settings-iptv-page ?tab= 同款约定);
 * - 数据:'all' → fetchLiveChannels({section:'all',page:1,pageSize:50,q});具体分类 →
 *   {section:'group',groupKey,page:1,pageSize:50,q};useLiveSection + queryKeys 工厂键 +
 *   keepPreviousData(与 LivePage 同款;Tab 切换不吞旧数据);30 秒周期刷新 + 回前台
 *   立即刷新(useLiveRefresh);公共请求一律 publicFetch(credentials:'omit');
 * - 主体:响应式多列网格(ui-layout §2.2:768~1023 两列、1024~1439 三列、≥1440 四~五列),
 *   Tailwind 断点映射:md=768(2 列)→ lg=1024(3 列)→ min-[1440px](4 列)→
 *   2xl=1536(5 列);<768 移动端线框未定义,取单列;卡片复用 ChannelTile
 *   (slot='current',nowIso 取响应快照;双层交互:中央 ▶ 直接起播,文字区导
 *   /live/watch/:channelId);
 * - 节目单详情跳转:now 直接起播,非直播进入 /live/programmes/:channelId 详情页
 * - 提示:
 *   接线模式,不复制再造状态推导)+ GuestActionNotice 宿主(游客收藏登录引导);
 * - 空组/加载/失败:SectionFrame 四态骨架(grid variant,失败仅重试本区)。
 */

/** 「全部」分类 Tab 的前端伪分组键(服务端 GroupPageDto 不提供「全部」组) */
const ALL_GROUP_KEY = 'all';

/** 搜索输入 → URL ?q= 的客户端防抖(api-reuse.md §2.3 明文 300ms) */
export const SEARCH_DEBOUNCE_MS = 300;

/** 分类网格页取数条数(单页平铺;服务端分页,本页固定第 1 页) */
const GRID_PAGE_SIZE = 50;

/** 频道网格视图('grid' 缺省多列网格;'list' 紧凑列表) */
type GridView = 'grid' | 'list';

export function ChannelGridPage(): ReactNode {
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshKey } = useLiveRefresh();
  const [guestNotice, setGuestNotice] = useState<string | null>(null);

  /* ---------------- URL 状态:?group / ?q / ?view(routing §2.2) ---------------- */

  const qParam = searchParams.get('q') ?? '';
  const groupParam = searchParams.get('group');
  const viewParam = searchParams.get('view');
  /** 视图:'grid' 缺省(缺省态不带参数);非法值一律回退 grid */
  const activeView: GridView = viewParam === 'list' ? 'list' : 'grid';

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void): void => {
      const next = new URLSearchParams(searchParams);
      mutate(next);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );

  const setQuery = useCallback(
    (q: string): void => {
      updateParams((params) => {
        if (q === '') {
          params.delete('q');
        } else {
          params.set('q', q);
        }
      });
    },
    [updateParams],
  );

  const selectGroup = useCallback(
    (groupKey: string): void => {
      updateParams((params) => {
        // 缺省「全部」不带参数(地址整洁);具体分类写 ?group= 供刷新/分享深链(FR-004)
        if (groupKey === ALL_GROUP_KEY) {
          params.delete('group');
        } else {
          params.set('group', groupKey);
        }
      });
    },
    [updateParams],
  );

  const selectView = useCallback(
    (view: GridView): void => {
      updateParams((params) => {
        if (view === 'grid') {
          params.delete('view');
        } else {
          params.set('view', view);
        }
      });
    },
    [updateParams],
  );

  /* ---------------- 搜索草稿:受控输入 + 300ms 防抖写 URL ---------------- */

  const [searchDraft, setSearchDraft] = useState(qParam);
  // URL q 外部变化(返回/前进/清除)时草稿跟随,避免输入框与 URL 脱节
  useEffect(() => {
    setSearchDraft(qParam);
  }, [qParam]);
  // 防抖:草稿与 URL 不一致期间,停笔 300ms 后写入 URL(每键重置计时,只在最终值发起查询)
  useEffect(() => {
    if (searchDraft === qParam) {
      return;
    }
    const timer = window.setTimeout(() => {
      setQuery(searchDraft);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchDraft, qParam, setQuery]);

  /* ---------------- 资源:分组清单 + 当前分类频道(useLiveSection,与 LivePage 同款) ---------------- */

  const groupsResource = useLiveSection(
    {
      domain: 'public',
      queryKey: queryKeys.public.liveGroups(),
      queryFn: ({ signal }) => fetchLiveGroups(signal),
    },
    refreshKey,
    true,
  );

  /** 激活分类键:缺省/空值/'all' → 伪分组 all;分组清单就绪后仍不匹配 → 回退 all(§2.2);
   *  清单未就绪时按 URL 原值取数(Screen 1 行尾入口只携带合法键,避免深链闪切) */
  const activeGroup = useMemo((): string => {
    if (groupParam === null || groupParam === '' || groupParam === ALL_GROUP_KEY) {
      return ALL_GROUP_KEY;
    }
    const items = groupsResource.data?.items;
    if (items === undefined) {
      return groupParam;
    }
    return items.some((group) => group.key === groupParam) ? groupParam : ALL_GROUP_KEY;
  }, [groupParam, groupsResource.data]);

  const channelsQuery: LiveChannelQuery =
    activeGroup === ALL_GROUP_KEY
      ? { section: 'all', page: 1, pageSize: GRID_PAGE_SIZE, q: qParam || undefined }
      : { section: 'group', groupKey: activeGroup, page: 1, pageSize: GRID_PAGE_SIZE, q: qParam || undefined };
  const channelsResource = useLiveSection(
    {
      domain: 'public',
      queryKey: queryKeys.public.liveChannels(channelsQuery),
      queryFn: ({ signal }) => fetchLiveChannels(channelsQuery, signal),
      placeholderData: keepPreviousData,
    },
    refreshKey,
    true,
  );

  const timezone = channelsResource.data?.timezone ?? groupsResource.data?.timezone ?? 'UTC';
  /** 节目单详情跳转:now 直接起播,非直播进详情页 */
  const openProgramme = useOpenProgramme(timezone);
  const items = channelsResource.data?.items ?? [];
  const activeGroupLabel =
    activeGroup === ALL_GROUP_KEY
      ? '全部频道'
      : (groupsResource.data?.items.find((group) => group.key === activeGroup)?.label ?? activeGroup);

  /* ---------------- 动作回调 ---------------- */

  const requireAuth = useCallback((actionLabel: string): void => {
    // 游客/未选档私有动作(收藏):登录引导提示,零请求(播放不经此,走共享 usePlayAction)
    setGuestNotice(actionLabel);
  }, []);

  /* ---------------- 分类条横滚(对齐 HeroUI Tabs.ListContainer scrollBy) ---------------- */

  const tabScrollerRef = useRef<HTMLDivElement>(null);
  /** chevron 点击:按容器宽 80% 平滑横滚,clamp 到可滚范围(与 HeroUI scrollBy 同算法) */
  const scrollTabsBy = useCallback((direction: number): void => {
    const el = tabScrollerRef.current;
    if (el === null) {
      return;
    }
    const size = el.clientWidth;
    const maxScroll = Math.max(0, el.scrollWidth - size);
    const next = Math.min(maxScroll, Math.max(0, el.scrollLeft + direction * size * 0.8));
    if (next === el.scrollLeft) {
      return;
    }
    el.scrollTo({ behavior: 'smooth', left: next });
  }, []);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-xl font-semibold text-foreground">Live 频道库</h1>
        <p className="text-sm text-muted">
          {channelsResource.data !== null
            ? `${String(channelsResource.data.total)} 个频道`
            : '正在加载频道库…'}
        </p>
      </header>

      {/* 工具条(§2.1 线框):左侧横向分类 Tabs;右侧搜索 + 网格/列表视图切换 */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Tabs
          selectedKey={activeGroup}
          onSelectionChange={(key) => {
            selectGroup(String(key));
          }}
          className="min-w-0 flex-1"
        >
          {/* 分类条横滚收口(对齐 HeroUI Tabs.ListContainer):ScrollShadow 横滑 + 溢出 chevron。
              容器供 bg-default/圆角;ScrollShadow 输出 data-left/right-scroll 状态,chevron 据此显隐。 */}
          <div className="group/tabwrap relative min-w-0 rounded-[calc(var(--radius)*2.5)] bg-default">
            <ScrollShadow
              ref={tabScrollerRef}
              orientation="horizontal"
              hideScrollBar
              size={64}
              className="min-w-0 rounded-[calc(var(--radius)*2.5)]"
            >
              <TabsList
                aria-label="频道分类"
                className="h-auto w-max min-w-full bg-transparent p-1"
              >
                <TabsTrigger
                  id={ALL_GROUP_KEY}
                  className="h-8 rounded-3xl px-4 text-muted data-selected:bg-segment data-selected:text-segment-foreground data-selected:shadow-surface group-data-[variant=default]/tabs-list:data-selected:shadow-surface dark:data-selected:bg-segment dark:data-selected:text-segment-foreground"
                >
                  全部
                </TabsTrigger>
                {groupsResource.data?.items.map((group) => (
                  <TabsTrigger
                    id={group.key}
                    key={group.key}
                    className="h-8 rounded-3xl px-4 text-muted data-selected:bg-segment data-selected:text-segment-foreground data-selected:shadow-surface group-data-[variant=default]/tabs-list:data-selected:shadow-surface dark:data-selected:bg-segment dark:data-selected:text-segment-foreground"
                  >
                    {group.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </ScrollShadow>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Scroll tabs left"
              onClick={() => {
                scrollTabsBy(-1);
              }}
              className="absolute start-1 top-1/2 z-[2] hidden size-4 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-foreground outline-none transition-opacity hover:opacity-70 group-has-[[data-left-scroll=true]]/tabwrap:inline-flex group-has-[[data-left-right-scroll=true]]/tabwrap:inline-flex"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Scroll tabs right"
              onClick={() => {
                scrollTabsBy(1);
              }}
              className="absolute end-1 top-1/2 z-[2] hidden size-4 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-foreground outline-none transition-opacity hover:opacity-70 group-has-[[data-right-scroll=true]]/tabwrap:inline-flex group-has-[[data-left-right-scroll=true]]/tabwrap:inline-flex"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        </Tabs>
        <div className="flex shrink-0 items-center gap-3">
          <SearchField
            className="flex min-w-0 flex-col gap-1"
            value={searchDraft}
            onChange={(value) => {
              setSearchDraft(value);
            }}
            aria-label="搜索频道"
          >
            <Label>搜索频道</Label>
            <InputGroup className="h-9 gap-0 overflow-hidden rounded-field border-field-border bg-field shadow-field hover:not-focus-within:border-field-border-hover hover:not-focus-within:bg-field-hover focus-within:border-field-border-focus focus-within:bg-field-focus focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-0">
              <Search aria-hidden="true" className="pointer-events-none ms-3 size-4 shrink-0 text-field-placeholder" />
              <Input
                placeholder="按频道名称搜索"
                className="h-auto min-w-0 flex-1 rounded-none border-0 bg-transparent px-3 py-2 text-base shadow-none hover:not-focus:not-focus-visible:bg-transparent focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none sm:text-sm dark:bg-transparent"
              />
              {/* 一键清空(US3 验收 3):RAC clearButtonProps 经 ButtonContext 注入;
                  空值时隐去(对齐原 data-empty 观感),中文化可读名 */}
              <Button
                aria-label="清空搜索"
                variant="ghost"
                size="icon-sm"
                className="me-2 size-5 shrink-0 rounded-md p-0 text-muted [[data-empty=true]_&]:pointer-events-none [[data-empty=true]_&]:opacity-0"
              >
                <X aria-hidden="true" className="size-3" />
              </Button>
            </InputGroup>
          </SearchField>
          <ToggleGroup
            selectionMode="single"
            disallowEmptySelection
            aria-label="视图切换"
            size="sm"
            spacing={0}
            selectedKeys={new Set([activeView])}
            onSelectionChange={(keys) => {
              const key = [...keys][0];
              if (key === 'list' || key === 'grid') {
                selectView(key);
              }
            }}
            className="[&_[data-slot=toggle-group-item]]:rounded-none [&_[data-slot=toggle-group-item]:first-child]:rounded-s-3xl [&_[data-slot=toggle-group-item]:last-child]:rounded-e-3xl"
          >
            <ToggleGroupItem
              id="grid"
              aria-label="网格视图"
              className="size-9 bg-default p-0 hover:bg-default-hover md:size-8 data-selected:bg-accent-soft data-selected:text-accent-soft-foreground data-selected:hover:bg-accent-soft-hover data-selected:hover:text-accent-soft-foreground data-selected:data-[hovered=true]:bg-accent-soft-hover data-selected:data-[hovered=true]:text-accent-soft-foreground data-selected:active:bg-accent-soft-hover data-selected:data-[pressed=true]:bg-accent-soft-hover"
            >
              <LayoutGrid aria-hidden="true" className="size-4" />
            </ToggleGroupItem>
            <ToggleGroupItem
              id="list"
              aria-label="列表视图"
              className="size-9 bg-default p-0 hover:bg-default-hover md:size-8 data-selected:bg-accent-soft data-selected:text-accent-soft-foreground data-selected:hover:bg-accent-soft-hover data-selected:hover:text-accent-soft-foreground data-selected:data-[hovered=true]:bg-accent-soft-hover data-selected:data-[hovered=true]:text-accent-soft-foreground data-selected:active:bg-accent-soft-hover data-selected:data-[pressed=true]:bg-accent-soft-hover"
            >
              <List aria-hidden="true" className="size-4" />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {guestNotice !== null ? (
        <div role="status">
          <GuestActionNotice actionLabel={guestNotice} onClose={() => setGuestNotice(null)} />
        </div>
      ) : null}

      {/* 主体(§2.1 线框多列平铺;SectionFrame 四态骨架,失败仅重试本区) */}
      <SectionFrame
        title={activeGroup === ALL_GROUP_KEY ? '全部频道' : `${activeGroupLabel} · 频道`}
        status={channelsResource.status}
        hasStaleContent={channelsResource.data !== null}
        isEmpty={channelsResource.data !== null && items.length === 0}
        emptyText={qParam !== '' ? '没有匹配的频道,换个关键词试试' : '该分类暂无频道'}
        skeletonVariant="grid"
        skeletonCount={8}
        onRetry={channelsResource.retry}
      >
        {items.length > 0 && activeView === 'grid' ? (
          /* 响应式多列网格(ui-layout §2.2 断点映射,见文件头注释):
              md(768~1023)两列 → lg(1024~1439)三列 → min-[1440px] 四列 → 2xl(≥1536)五列 */
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 min-[1440px]:grid-cols-4 2xl:grid-cols-5">
            {items.map((row) => (
              <ChannelTile
                key={row.media.id}
                row={row}
                slot="current"
                nowIso={channelsResource.data?.now ?? null}
                timezone={timezone}
                onOpenProgramme={openProgramme}
                onRequireAuth={requireAuth}
              />
            ))}
          </div>
        ) : null}
        {items.length > 0 && activeView === 'list' ? (
          /* 紧凑列表视图(view=list;routing §2.2 轻量切换,实现保持最小):
              行 = 频道名 + 分组/当前节目,行尾共享 PlayButton(唯一播放管线) */
          <ul className="flex min-w-0 flex-col divide-y divide-border">
            {items.map((row) => (
              <li key={row.media.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{row.media.title}</p>
                  <p className="truncate text-sm text-muted">
                    {row.groupLabel}
                    {row.current !== null ? ` · 正在播 ${row.current.title}` : ''}
                  </p>
                </div>
                <PlayButton
                  mediaId={row.media.id}
                  title={row.media.title}
                  size="sm"
                  variant="outline"
                  label="播放"
                  ariaLabel={`播放 ${row.media.title} 当前直播`}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </SectionFrame>

    </div>
  );
}
