import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { parseDate } from '@internationalized/date';
import type { ExperienceProgrammeDto } from '@hmp/shared';
import { Alert, Button, Chip, Drawer, Label, ListBox, SearchField, Select, Skeleton } from '@heroui/react';
import { ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { RetryableAlert } from '../../shared/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchGuideWindow, useGuideWindow } from './useGuideWindow';
import { EPG_QUERY_STALE_TIME_MS, useAppQuery } from '../../shared/query/hooks';
import { GuideDateTabs } from './GuideDateTabs';
import { GuideScrollContainer } from './GuideScrollContainer';
import { GuideWall, CHANNEL_COL_PX, type GuideProgrammeRef } from './GuideWall';
import { GuideChannelList } from './GuideChannelList';
import { PX_PER_MINUTE, utcToPx, windowSpanPx } from './guide-time';
import { serverNowMs } from '../../shared/time/server-clock';
import { consumeGuideSessionSnapshot, GUIDE_WALL_SESSION_KEY, saveGuideSessionSnapshot } from './guide-session-state';
import { usePlayAction } from '../playback/use-play-action';
import { useSession } from '../../app/session-provider';
import { useAuthAction } from '../../app/action-coordinator';
import { useFavoriteChannelIds, useFavoriteState, useFavoriteToggleMutation } from '../favorites/use-favorites';
import { fetchFavoriteChannels } from '../favorites/favorites-api';
import { publicFetch } from '../../shared/fetch';
import { queryKeys } from '../../shared/query/keys';
import { useAppToast } from '../../shared/ui/toast';
import { ProgrammeDetailPanel, type ProgrammeStatus } from '../shared-programme/ProgrammeDetailPanel';

/**
 * EPG 节目单页(T116/T117/T118/T119/T120;FR-025~027、FR-042~045、A-008、ui.md §6;
 * 012 T022/T023/T025:FR-013/FR-015/FR-016/FR-018):
 * - /live/guide 公共路由(US6 接入 routes.tsx;可经详情面板「查看节目单」等直达);
 * - date/from/channelPage/pageSize/view 写 URL 查询参数作为公共浏览状态(012 url-state
 *   §1 冻结契约):详情返回或登录取消后恢复原日期、频道与时间位置(FR-045/FR-018);
 *   date 缺省今天(非法格式/非法日历日静默回落);from/to 缺省 = 服务端「该日完整
 *   24 小时」默认窗口(真实日界;旧链接里的日内子窗口 from/to 仍受支持并原样透传);
 * - 公共取数经统一数据层 useAppQuery(public 域;键取自 queryKeys.public.guide
 *   工厂;staleTime 60s EPG 慢变;signal 透传/缓存/后台刷新由数据层承担;
 *   placeholderData keepPreviousData:切日期/频道页时旧窗口保持可见):
 *   409 回今天的旧窗口响应不回写;失败保留旧窗口续显;
 * - T023(FR-015;015 ui-layout §3.2.1):首次进入把当前时刻线(NOW Line)水平
 *   居中(当前节目与后续排期同屏),非今天日期锚定窗口起点(真实 now 在历史/
 *   未来窗口会被 clamp 到边缘,语义失真);时区说明恒显于页头;同一窗口身份重复
 *   渲染(自动刷新)不重定位——手动浏览过去/未来不被拉回(FR-016);
 * - 服务端基准时钟(016 spec 基准时间条款):所有时间展示与 EPG 进度以
 *   shared/time/server-clock 校准时刻为准(响应携带 now 即校准;未校准回落
 *   响应快照,不臆造浏览器本地时钟);墙/列表内部经 useServerNow tick 平滑推进;
 * - T023(FR-016、url-state §1 规则4):「回到现在」仅恢复今天+当前窗口
 *   (删 date/from/to),频道分页/页大小/视图与既有筛选参数一律保留;
 * - T022(FR-013、ui.md §2):节目详情挂载共享面板 shared-programme/ProgrammeDetailPanel
 *   (与直播首页三区同一组件);节目块点击只开面板不播放(§3.4);status 由宿主按
 *   serverNow 推导(时段含 now→now;未开始→upcoming;已结束→ended;无节目→none);
 *   主操作=播放该频道当前直播(频道语义,经 usePlayAction 统一入口);收藏=Profile 级
 *   收藏频道(游客/未选档走统一登录引导,零请求;§1.5);「查看节目单」在本页语义为
 *   关闭面板回到节目单并聚焦窗口标题;
 * - T025(FR-018、url-state §1 规则3):详情面板打开前把节目单滚动与焦点锚写入
 *   模块级会话快照(guide-session-state,不进 URL/浏览器存储),面板返回时恢复;
 *   页面刷新回缺省定位可接受;
 * - 「回到现在」清空 date/from/to(保留分页/视图/筛选)回今天;
 * - 409 GUIDE_DATE_EXPIRED:回今天(按 problem.allowedDates 首日)并提示「日期已更新」,
 *   丢弃旧窗口响应;422 GUIDE_WINDOW_TOO_LARGE:提示减少每页频道数、保留频道页;
 * - 时间轴浏览:一次展示所选日期完整 24 小时(真实日界,与服务端同源
 *   @internationalized/date,不加 24h;DST 23/25 小时日按真实日长);
 * - 播放统一经 US3 usePlayAction(游客先登录选档,登录前不请求媒体流)。
 */

const PAGE_SIZES = [20, 30, 50] as const;
interface GuideDirectoryChannel {
  readonly id: string;
  readonly title: string;
  readonly group: string | null;
}

const TIMELINE_STEP_PX = 120 * PX_PER_MINUTE;
const channelNameOrder = new Intl.Collator('zh-CN', { numeric: true });
const VIEWS = ['wall', 'list'] as const;

interface GuideUrlState {
  readonly date?: string;
  readonly fromMs?: number;
  readonly toMs?: number;
  readonly channelPage: number;
  readonly pageSize: number;
  readonly view: (typeof VIEWS)[number];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 'YYYY-MM-DD' 是否为真实日历日(012 url-state §1 规则2:非法值静默回落缺省) */
function isValidCalendarDate(value: string): boolean {
  try {
    parseDate(value);
    return true;
  } catch {
    return false;
  }
}

/** URL 查询参数 → 视图状态(非法值回落缺省;不因伪造参数崩溃) */
function readUrlState(params: URLSearchParams): GuideUrlState {
  const rawDate = params.get('date');
  const date =
    rawDate !== null && DATE_PATTERN.test(rawDate) && isValidCalendarDate(rawDate) ? rawDate : undefined;
  const fromMs = parseIsoParam(params.get('from'));
  const toMs = parseIsoParam(params.get('to'));
  const channelPageRaw = Number.parseInt(params.get('channelPage') ?? '1', 10);
  const channelPage = Number.isInteger(channelPageRaw) && channelPageRaw >= 1 ? channelPageRaw : 1;
  const pageSizeRaw = Number.parseInt(params.get('pageSize') ?? '20', 10);
  const pageSize = PAGE_SIZES.includes(pageSizeRaw as (typeof PAGE_SIZES)[number]) ? pageSizeRaw : 20;
  const viewRaw = params.get('view');
  const view = viewRaw === 'list' ? 'list' : 'wall';
  return { date, fromMs, toMs, channelPage, pageSize, view };
}

function parseIsoParam(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/** 详情面板目标(节目块点击;programme=null 语义为「无节目数据」,墙/列表不产生) */
interface GuideDetailTarget {
  readonly mediaId: string;
  readonly channelTitle: string;
  /** 频道台标引用(详情抽屉海报区) */
  readonly posterRef: string | null;
  readonly programme: ExperienceProgrammeDto | null;
}

/**
 * 面板四状态宿主裁决(T022;取代旧组件内 serverNow 推导):
 * 节目时段含 now → now;未开始 → upcoming;已结束 → ended;无节目 → none。
 * now 取服务端基准钟(016 spec 基准时间条款;未校准回落响应快照 data.now),
 * 不用浏览器本地时钟;无效时不猜,按 none 呈现(墙内打开时 data.now 恒在,
 * 实际不可达;共享面板 none 态保留频道身份与播放主操作,§2.5)。
 */
function deriveProgrammeStatus(programme: ExperienceProgrammeDto | null, nowMs: number | null): ProgrammeStatus {
  if (programme === null || nowMs === null || !Number.isFinite(nowMs)) {
    return 'none';
  }
  const startMs = Date.parse(programme.startsAt);
  const endMs = Date.parse(programme.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return 'none';
  }
  if (startMs <= nowMs && nowMs < endMs) {
    return 'now';
  }
  return nowMs < startMs ? 'upcoming' : 'ended';
}

export function GuidePage(): ReactNode {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const url = useMemo(() => readUrlState(searchParams), [searchParams]);
  const { play } = usePlayAction();
  const { startLogin } = useAuthAction();
  const session = useSession();
  const [detail, setDetail] = useState<GuideDetailTarget | null>(null);
  const [navSeq, setNavSeq] = useState(0);
  const /** 节目单滚动容器(T025 快照读写) */
    scrollRef = useRef<HTMLDivElement | null>(null);
  const /** 详情关闭方式:restore=恢复触发节目块焦点;guide=已锚到窗口标题 */
    detailCloseModeRef = useRef<'restore' | 'guide'>('restore');
  const /** 上一渲染的详情目标(检测「开→关」沿触发恢复) */
    prevDetailRef = useRef<GuideDetailTarget | null>(null);
  const /** 409 自动回今天只执行一次的守卫 */
    expiredHandledRef = useRef<string | null>(null);
  /**
   * 切日时保持「一天中的时间位置」(无级切换):切换前记录视口中心相对当日 00:00
   * 的像素偏移,新一日数据到达后按同一偏移居中定位,而不是跳回 00:00。
   */
  const pendingDayAnchorPxRef = useRef<number | null>(null);
  /** 边界接续方向:拖到右端接下一日、拖到左端接上一日(autoPosition 用) */
  const pendingEdgeRef = useRef<'next' | 'prev' | 'continue' | null>(null);
  /** 'continue' 模式:切日后应保持的 scrollLeft(视觉连续) */
  const pendingContinueScrollRef = useRef(0);
  /** 接续冷却:切换后的回弹滚动不再次触发切换 */
  const edgeSwitchAtRef = useRef(0);
  const lastScrollLeftRef = useRef(0);
  const queryClient = useQueryClient();

  // 收藏频道(T022 最小接线):身份未定(null)时无乐观写/无失效目标;
  // 仅在已选档的 onFavorite 内 mutate —— 游客/未选档不产生任何 /me 请求(ui.md §1.5)
  const activeProfileId = session.session?.activeProfile?.id ?? null;
  // 收藏态按需取:仅在已选档且打开详情时请求(/me 请求不为浏览页平白增加)
  const detailFavorited = useFavoriteState(activeProfileId, detail?.mediaId ?? null, detail !== null);
  /** 频道列收藏标记(已选档取一次收藏列表;与其他收藏视图共享缓存) */
  const favoriteIds = useFavoriteChannelIds(activeProfileId);
  const toast = useAppToast();
  const favoriteToggle = useFavoriteToggleMutation(activeProfileId, {
    id: detail?.mediaId ?? '',
    title: detail?.channelTitle ?? '',
    unavailable: false,
  });

  /** URL 更新(公共浏览状态;详情返回/登录取消后经 URL 恢复) */
  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void, focus = true): void => {
      const next = new URLSearchParams(searchParams);
      mutate(next);
      setSearchParams(next, { replace: false });
      if (focus) {
        setNavSeq((value) => value + 1);
      }
    },
    [searchParams, setSearchParams],
  );

  const [expiredNotice, setExpiredNotice] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');
  const [channelGroup, setChannelGroup] = useState<string | null>(null);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [sortByName, setSortByName] = useState(false);
  const [channelToLocate, setChannelToLocate] = useState<string | null>(null);
  /** Phase 2B:本地关键词过滤(频道名) */
  const [localFilter, setLocalFilter] = useState('');
  /** Phase 3(0016):节目类型筛选(来源频道 categories 去重聚合) */
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const filterFavorites = favoriteOnly && activeProfileId !== null;
  const localTerm = localFilter.trim().toLocaleLowerCase();
  const customChannels = channelGroup !== null || filterFavorites || sortByName || localTerm !== '' || categoryFilter !== null;
  const directory = useAppQuery({
    domain: 'public',
    queryKey: queryKeys.public.guideChannels(),
    queryFn: ({ signal }) => publicFetch<{ channels: GuideDirectoryChannel[] }>('/public/guide/channels', { signal }),
    enabled: filterOpen || customChannels,
    staleTime: EPG_QUERY_STALE_TIME_MS,
  });
  const guideFavorites = useAppQuery({
    domain: 'profile',
    queryKey: [...queryKeys.profile(activeProfileId ?? '').favorites(), 'guide'],
    enabled: filterFavorites,
    queryFn: async ({ signal }) => {
      const ids = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await fetchFavoriteChannels({ cursor, limit: 100, signal });
        for (const item of page.items) ids.add(item.media.id);
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return ids;
    },
  });
  const directoryChannels = directory.data?.channels;
  const selectedChannels = useMemo(() => {
    if (directoryChannels === undefined || (filterFavorites && guideFavorites.data === undefined)) return undefined;
    let rows = directoryChannels.filter((channel) =>
      (channelGroup === null || (channel.group ?? '其他') === channelGroup) &&
      (!filterFavorites || guideFavorites.data?.has(channel.id)));
    // Phase 2B:本地关键词过滤——匹配频道名
    if (localTerm !== '') {
      rows = rows.filter((channel) => channel.title.toLocaleLowerCase().includes(localTerm));
    }
    if (sortByName) rows.sort((left, right) => channelNameOrder.compare(left.title, right.title));
    return rows;
  }, [directoryChannels, channelGroup, filterFavorites, guideFavorites.data, sortByName, localTerm]);
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const channel of directoryChannels ?? []) {
      const group = channel.group ?? '其他';
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    return [...counts].sort(([left], [right]) => channelNameOrder.compare(left, right));
  }, [directoryChannels]);

  const searchTerm = channelSearch.trim().toLocaleLowerCase();
  const channelMatches = searchTerm === '' ? [] : (selectedChannels ?? []).flatMap((channel, index) =>
    channel.title.toLocaleLowerCase().includes(searchTerm) ? [{ channel, index }] : []);

  const channelIds = customChannels && selectedChannels !== undefined
    ? selectedChannels.slice((url.channelPage - 1) * url.pageSize, url.channelPage * url.pageSize)
        .map((channel) => channel.id).join(',')
    : undefined;
  const resource = useGuideWindow({
    date: url.date,
    fromMs: url.fromMs,
    toMs: url.toMs,
    page: url.channelPage,
    pageSize: url.pageSize,
    channelIds,
  });
  const data = resource.data;
  // 切换查询键时会保留旧窗口，只渲染当前关键词匹配的行。
  const visibleWindow = useMemo(() => {
    if (data === null || (localTerm === '' && categoryFilter === null)) return data;
    let result = data;
    if (localTerm !== '' && channelIds !== undefined) {
      const visibleIds = new Set(channelIds.split(','));
      result = { ...result, channels: result.channels.filter((channel) => visibleIds.has(channel.media.id)) };
    }
    // Phase 3(0016):category 筛选 —— 仅保留 categories 匹配的频道(无 categories 的不匹配)
    if (categoryFilter !== null) {
      result = { ...result, channels: result.channels.filter((channel) => {
        const cats = (channel as Record<string, unknown>).categories as string[] | undefined;
        return Array.isArray(cats) && cats.includes(categoryFilter);
      }) };
    }
    return result;
  }, [data, localTerm, channelIds, categoryFilter]);
  /** Phase 3(0016):从当前可见数据中提取去重 categories(用于渲染筛选条) */
  const guideCategories = useMemo(() => {
    if (data === null) return [];
    const cats = new Set<string>();
    for (const channel of data.channels) {
      const channelCats = (channel as Record<string, unknown>).categories as string[] | undefined;
      if (Array.isArray(channelCats)) {
        for (const cat of channelCats) cats.add(cat);
      }
    }
    return [...cats].sort((left, right) => channelNameOrder.compare(left, right));
  }, [data]);
  const totalChannels = (customChannels ? selectedChannels?.length : data?.totalChannels) ?? 0;

  useEffect(() => {
    if (filterOpen || channelToLocate === null || data === null || data.page !== url.channelPage ||
        !data.channels.some((channel) => channel.media.id === channelToLocate)) return;
    const container = scrollRef.current;
    const row = Array.from(container?.querySelectorAll<HTMLElement>('[data-guide-channel]') ?? [])
      .find((element) => element.dataset.guideChannel === channelToLocate);
    if (container === null || row === undefined) return;
    const frame = requestAnimationFrame(() => {
      const stickyHeader = container.querySelector<HTMLElement>('[data-guide-time-ruler]');
      container.scrollTop += row.getBoundingClientRect().top - container.getBoundingClientRect().top - (stickyHeader?.offsetHeight ?? 0);
      row.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      setChannelToLocate(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [channelToLocate, data, filterOpen, url.channelPage, url.view]);

  useEffect(() => {
    if (!resource.dateExpired) {
      return;
    }
    const stamp = `${resource.expiredAllowedDates?.[0] ?? ''}`;
    if (expiredHandledRef.current === stamp) {
      return;
    }
    expiredHandledRef.current = stamp;
    setExpiredNotice(true);
    const next = new URLSearchParams(searchParams);
    next.delete('from');
    next.delete('to');
    next.delete('channelPage');
    const fallback = resource.expiredAllowedDates?.[0];
    if (fallback === undefined || next.get('date') === fallback) {
      next.delete('date');
    } else {
      next.set('date', fallback);
    }
    setSearchParams(next, { replace: true });
  }, [resource.dateExpired, resource.expiredAllowedDates, searchParams, setSearchParams]);

  const timezone = data?.timezone ?? 'UTC';

  // T023(FR-015;015 ui-layout §3.2.1):窗口身份(from|to)变化(首次进入/切日/
  // 回到现在)才重新定位;自动刷新产生同窗口数据,key 不变 → 容器不重定位
  // (FR-016 不拉回)。定位锚:
  // - 今天:当前时刻线(NOW Line)水平居中(015 §3.2.1「页面初始化自动水平居中
  //   当前时刻线」;当前节目与后续排期同屏可见,FR-015);
  // - 非今天(历史/未来日期):锚定窗口起点,不用真实 now(其会被 clamp 到窗口
  //   边缘,「当前时刻附近」语义失真);
  // - now 取服务端基准钟(016 spec 基准时间条款),未校准回落响应快照 data.now
  /** 当前日与相邻日(按服务端 allowedDates 裁边) */
  const dayIndex = data === null ? -1 : data.allowedDates.indexOf(data.date);
  const nextDate = dayIndex >= 0 ? data?.allowedDates[dayIndex + 1] : undefined;
  const prevDate = dayIndex > 0 ? data?.allowedDates[dayIndex - 1] : undefined;
  /** 前一日窗口(头部段):与预取同键 */
  const prevDayResource = useQuery({
    queryKey: queryKeys.public.guide({ date: prevDate, page: url.channelPage, pageSize: url.pageSize, channelIds }),
    queryFn: ({ signal }) =>
      fetchGuideWindow({ date: prevDate ?? '', page: url.channelPage, pageSize: url.pageSize, channelIds }, signal),
    enabled: prevDate !== undefined && prevDate !== '',
    staleTime: EPG_QUERY_STALE_TIME_MS,
  });

  /** 次日窗口(尾巴段):与预取同键,通常直接命中缓存 */
  const nextDayResource = useQuery({
    queryKey: queryKeys.public.guide({ date: nextDate, page: url.channelPage, pageSize: url.pageSize, channelIds }),
    queryFn: ({ signal }) =>
      fetchGuideWindow({ date: nextDate ?? '', page: url.channelPage, pageSize: url.pageSize, channelIds }, signal),
    enabled: nextDate !== undefined && nextDate !== '',
    staleTime: EPG_QUERY_STALE_TIME_MS,
  });

  /** 当天窗口宽度(拖拽接续判定用) */
  const spanPx = data === null ? 0 : windowSpanPx(Date.parse(data.from), Date.parse(data.to));
  /** 前一日头部段宽度(与 GuideWall 的 TAIL_MINUTES 保持一致) */
  const headSpanPx = prevDate === undefined ? 0 : 360 * 6;
  /** 当天 00:00 在容器坐标中的位置 */
  const dayStartX = CHANNEL_COL_PX + headSpanPx;

  const autoPosition = useMemo(() => {
    if (data === null) {
      return undefined;
    }
    const fromMs = Date.parse(data.from);
    const toMs = Date.parse(data.to);
    const spanPx = windowSpanPx(fromMs, toMs);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return undefined;
    }
    // 仅在「跨日接续」待定位时把相邻日段纳入 key:段数据晚到需要按同一锚点重定位;
    // 常驻浏览时 key 保持稳定,避免数据加载把用户当前位置拽走(实测会跳回「现在」)
    const segmentSuffix =
      pendingEdgeRef.current === 'continue'
        ? `|${prevDayResource.data?.date ?? '-'}|${nextDayResource.data?.date ?? '-'}`
        : '';
    const key = `${data.from}|${data.to}${segmentSuffix}`;
    const isToday = data.date === data.allowedDates[0];
    if (!isToday) {
      // 边界接续:下一日从 00:00 开始(与上一日 24:00 无缝衔接);上一日对齐到 24:00
      if (pendingEdgeRef.current === 'next') {
        return { key, anchorX: dayStartX, align: 'start' as const };
      }
      if (pendingEdgeRef.current === 'prev') {
        return { key, anchorX: dayStartX + spanPx, align: 'start' as const };
      }
      if (pendingEdgeRef.current === 'continue') {
        // 视觉连续:新一日的 scrollLeft 由切日时按「同一时间点」换算得出
        return { key, anchorX: Math.max(dayStartX, pendingContinueScrollRef.current), align: 'start' as const };
      }
      // 日内锚(切日保持同一时间位置);无挂起锚(首次进入/回到现在后)仍锚窗口起点
      const pending = pendingDayAnchorPxRef.current;
      if (pending !== null) {
        return {
          key,
          anchorX: dayStartX + Math.min(Math.max(pending, 0), spanPx),
          align: 'center' as const,
        };
      }
      return { key, anchorX: 0, align: 'start' as const };
    }
    const snapshotNowMs = Date.parse(data.now);
    const nowMs = serverNowMs() ?? (Number.isFinite(snapshotNowMs) ? snapshotNowMs : null);
    if (nowMs === null) {
      return undefined;
    }
    const nowX = Math.min(Math.max(utcToPx(nowMs, fromMs), 0), spanPx);
    return { key, anchorX: dayStartX + nowX, align: 'center' as const };
  }, [data, prevDayResource.data?.date, nextDayResource.data?.date]);

  const selectDate = useCallback(
    (date: string, edge: 'next' | 'prev' | 'continue' | null = null, continueScrollLeft = 0): void => {
      setDetail(null);
      setExpiredNotice(false);
      if (edge !== null) {
        // 边界接续:不沿用「时间位置」锚,而是由 autoPosition 对齐到日界
        pendingDayAnchorPxRef.current = null;
        pendingEdgeRef.current = edge;
        pendingContinueScrollRef.current = continueScrollLeft;
        edgeSwitchAtRef.current = Date.now();
      } else {
        pendingEdgeRef.current = null;
        // 记录当前视口中心相对当日 00:00 的偏移(内容坐标,去掉频道列),供新一日复用
        const container = scrollRef.current;
        if (container !== null && container.clientWidth > 0) {
          const centerContentX = container.scrollLeft + container.clientWidth / 2;
          pendingDayAnchorPxRef.current = Math.max(0, centerContentX - dayStartX);
        }
      }
      updateParams((params) => {
        if (date === (data?.allowedDates[0] ?? '')) {
          params.delete('date');
        } else {
          params.set('date', date);
        }
        params.delete('from');
        params.delete('to');
        params.delete('channelPage');
      });
    },
    [data?.allowedDates, updateParams],
  );

  // 边界接续锚保留一小段时间:目标日数据到达后,相邻日段可能晚一步加载并触发
  // 再次定位(宽度变大);过早清空会让锚点回落到 0(实测落点跳到日首)。
  useEffect(() => {
    const timer = setTimeout(() => {
      pendingEdgeRef.current = null;
    }, 1500);
    return () => clearTimeout(timer);
  }, [data?.date]);

  /**
   * 预取相邻日期(昨天/明天,按服务端 allowedDates 裁边):切日时新窗口已在缓存里,
   * 命中即渲染(配合 keepPreviousData,页面不出现加载空白)——「无级切换」的数据面。
   * prefetchQuery 仅在缓存缺失/过期时发请求,重复渲染不会放大请求数。
   */
  useEffect(() => {
    if (data === null) {
      return;
    }
    const index = data.allowedDates.indexOf(data.date);
    const neighbours = [data.allowedDates[index + 1], data.allowedDates[index - 1]].filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    for (const date of neighbours) {
      const query = { date, page: url.channelPage, pageSize: url.pageSize, channelIds };
      void queryClient.prefetchQuery({
        queryKey: queryKeys.public.guide(query),
        queryFn: ({ signal }) => fetchGuideWindow(query, signal),
        staleTime: EPG_QUERY_STALE_TIME_MS,
      });
    }
  }, [data, url.channelPage, url.pageSize, channelIds, queryClient]);



  // 连续拖拽跨日:拖到当天末尾自动接上后一天(24:00 == 次日 00:00,视觉连续);
  // 反向拖到起点接前一天。冷却 600ms,避免接续后的滚动回弹再次触发。
  useEffect(() => {
    const container = scrollRef.current;
    if (container === null) {
      return;
    }
    let raf = 0;
    const onScroll = (): void => {
      if (raf !== 0) {
        return;
      }
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = scrollRef.current;
        if (el === null || spanPx <= 0) {
          return;
        }
        const left = el.scrollLeft;
        lastScrollLeftRef.current = left;
        /**
         * 越界即提交(不再依赖滚动方向或冷却):
         * - 落在 24:00 右侧(尾巴段)→ 接次日,锚点 = left − 当天宽;
         * - 落在 00:00 左侧(头部段)→ 接前一日,锚点 = left + 当天宽;
         * 锚点夹在 [日首, 日尾) 内,避免定位后再次越界形成连环跳日。
         */
        const dayEndX = dayStartX + spanPx;
        const maxScroll = el.scrollWidth - el.clientWidth;
        const clampAnchor = (value: number): number => Math.min(Math.max(value, dayStartX), dayEndX - 2);
        /**
         * 双向接续,两套触发条件:
         * 1) 段数据已到:越过日界(头/尾段)即提交,落点按同一时间点换算;
         * 2) 段数据未到(内容宽度不够、滚不到日界):滚到内容尽头/开头即提交,
         *    否则用户会卡在尽头(实测:尾段未加载时无法跨日)。
         */
        const atContentEnd = maxScroll > 0 && left >= maxScroll - 1;
        const atContentStart = left <= 0;
        if (nextDate !== undefined && (left >= dayEndX || atContentEnd)) {
          const anchor = clampAnchor(left - spanPx);
          if (Math.abs(anchor - left) > 2) {
            startTransition(() => selectDate(nextDate, 'continue', anchor));
          }
        } else if (prevDate !== undefined && (left < dayStartX || atContentStart)) {
          const anchor = clampAnchor(left + spanPx);
          if (Math.abs(anchor - left) > 2) {
            startTransition(() => selectDate(prevDate, 'continue', anchor));
          }
        }
      });
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
    };
  }, [nextDate, prevDate, selectDate]);


  const goNow = useCallback((): void => {
    setDetail(null);
    setExpiredNotice(false);
    pendingDayAnchorPxRef.current = null;
    // T023(FR-016、url-state §1 规则4):仅恢复今天 + 当前窗口(删 date/from/to);
    // 其余参数(频道分页/页大小/视图与既有筛选)一律保留,不清筛选。
    updateParams((params) => {
      params.delete('date');
      params.delete('from');
      params.delete('to');
    });
    // 已在今天(窗口不变,key 不变 → 容器不会重定位):平滑把 NOW 线带回视口
    // 居中(015 §3.2.1 同一对齐语义);非今天:跳过即时滚动——新窗口数据到达后
    // 由 autoPosition(align='start',窗口起点)定位,避免先滚到旧窗口 clamp
    // 位置再跳转的抖动
    if (autoPosition !== undefined && autoPosition.align === 'center' && scrollRef.current) {
      const container = scrollRef.current;
      const left = Math.max(0, autoPosition.anchorX - container.clientWidth / 2);
      // 距离超过一屏时直接定位(平滑滚动几千像素要数秒,观感像"没反应");
      // 近距离仍用平滑,保留"回到此刻"的方向感
      const far = Math.abs(left - container.scrollLeft) > container.clientWidth;
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ left, behavior: far ? 'auto' : 'smooth' });
      } else {
        container.scrollLeft = left;
      }
    }
  }, [autoPosition, updateParams]);


  const moveTimeline = (direction: -1 | 1): void => {
    const container = scrollRef.current;
    if (container !== null) {
      container.scrollLeft += direction * TIMELINE_STEP_PX;
    }
  };

  const resetChannelPage = (): void => {
    if (url.channelPage !== 1) updateParams((params) => params.delete('channelPage'), false);
  };

  const locateChannel = (index: number, id: string): void => {
    const page = Math.floor(index / url.pageSize) + 1;
    if (page !== url.channelPage) {
      updateParams((params) => {
        if (page === 1) params.delete('channelPage');
        else params.set('channelPage', String(page));
      }, false);
    }
    setChannelToLocate(id);
    setFilterOpen(false);
  };

  const changePage = useCallback(
    (delta: 1 | -1): void => {
      updateParams((params) => {
        const nextPage = Math.max(1, url.channelPage + delta);
        if (nextPage === 1) {
          params.delete('channelPage');
        } else {
          params.set('channelPage', String(nextPage));
        }
      });
    },
    [url.channelPage, updateParams],
  );

  /** 关闭详情(mode=restore 恢复触发块焦点;mode=guide 已锚到窗口标题,免重复恢复) */
  const closeDetail = useCallback((mode: 'restore' | 'guide' = 'restore'): void => {
    detailCloseModeRef.current = mode;
    setDetail(null);
  }, []);

  const onOpenProgramme = useCallback((ref: GuideProgrammeRef): void => {
    // T025:打开详情前把节目单滚动与焦点锚写入会话快照(模块级内存;不进 URL/storage),
    // 返回(面板关闭)时恢复——恢复由构造保证,不依赖面板期间 DOM 恰好没动。
    const container = scrollRef.current;
    saveGuideSessionSnapshot(GUIDE_WALL_SESSION_KEY, {
      scrollLeft: container?.scrollLeft ?? 0,
      scrollTop: container?.scrollTop ?? 0,
      focusKey: ref.programme.key,
    });
    // 详情选择写入组件状态(URL 浏览位置不动,返回即恢复原位置)
    setDetail({
      mediaId: ref.mediaId,
      channelTitle: ref.channelTitle,
      posterRef: ref.posterRef ?? null,
      programme: ref.programme,
    });
  }, []);

  // T025:详情「开→关」沿触发恢复(滚动 + 触发节目块焦点;SPA 回访场景由
  // GuideScrollContainer 首次定位消费同一快照兜底)
  useEffect(() => {
    const wasOpen = prevDetailRef.current !== null;
    prevDetailRef.current = detail;
    if (detail !== null || !wasOpen) {
      return;
    }
    const snapshot = consumeGuideSessionSnapshot(GUIDE_WALL_SESSION_KEY);
    if (snapshot === null) {
      return;
    }
    const container = scrollRef.current;
    if (container !== null) {
      container.scrollLeft = snapshot.scrollLeft;
      container.scrollTop = snapshot.scrollTop;
    }
    if (detailCloseModeRef.current === 'restore' && snapshot.focusKey !== null) {
      let block: HTMLElement | null = null;
      for (const candidate of container?.querySelectorAll<HTMLElement>('[data-programme-key]') ?? []) {
        if (candidate.getAttribute('data-programme-key') === snapshot.focusKey) {
          block = candidate;
          break;
        }
      }
      // preventScroll:先恢复滚动锚,焦点移动不二次改写滚动位置
      block?.focus({ preventScroll: true });
    }
  }, [detail]);

  const onPlayChannel = useCallback(
    (mediaId: string, channelTitle: string): void => {
      // US3 统一受控播放(游客先登录选档,登录前不请求媒体流);详情面已先关闭
      play({ mediaId, title: channelTitle });
    },
    [play],
  );

  const channelRangeStart = (url.channelPage - 1) * url.pageSize + 1;
  const channelRangeEnd = data !== null ? Math.min(url.channelPage * url.pageSize, totalChannels) : url.channelPage * url.pageSize;
  const hasMoreChannels = data === null || url.channelPage * url.pageSize < totalChannels;
  const selectedDate = url.date ?? data?.allowedDates[0];
  const windowLabel =
    data !== null
      ? `${new Date(data.from).toISOString().slice(11, 16)}–${new Date(data.to).toISOString().slice(11, 16)} UTC`
      : undefined;

  return (
    // 铺满布局可视高度:根 → 卡片 → 墙体逐层 flex-1/min-h-0,滚动发生在墙内
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      {/* 页头:标题行(标题 + 时区说明)+ 日期条独占一行。
          参照页把日期放在顶部导航层而非工具栏内——7 日胶囊条约 520px,与工具栏控件
          同排必然换行并把工具栏撑成两行(实测 90px);并入页头后工具栏恒为单行。
          日期条占满整行宽度(不与标题/时区争宽,390 窄窗下才不会被挤成一条缝),
          内部单行横滑;加载态占位文案与 role 不变。 */}
      {/* 顶部控制区(产品要求:日期条与工具条合成一个整体,不再分成两块卡片):
          第一行 = 日期胶囊条,第二行 = 回到现在 / 显示与筛选 / ±2h;同一圆角容器,
          行间用分隔线区分层级。页面标题保留 h1 语义但不呈现可见文案。 */}
      {/* 顶部控制区(单行):左侧日期胶囊条,右侧动作(回到现在 / 显示与筛选 / ±2h)。
          窄窗自动换行(flex-wrap);页面标题保留 h1 语义但不呈现可见文案。 */}
      {/* 409:日期已更新提示(回今天;旧窗口响应已丢弃) */}
      {expiredNotice ? (
        <div role="status">
          <Alert status="warning" className="w-full">
            <Alert.Title>日期已更新,已回到今天</Alert.Title>
            <Alert.Description>原日期已不在可浏览范围(家庭日期跨日),已为您回到今天并丢弃旧窗口。</Alert.Description>
          </Alert>
        </div>
      ) : null}

      {/* 422:窗口内节目过多提示(保留频道页;全天窗口下的对策是减少每页频道数) */}
      {resource.windowTooLarge ? (
        <div role="alert">
          <Alert status="warning" className="w-full">
            <Alert.Title>窗口内节目过多</Alert.Title>
            <Alert.Description>该日期全天节目数量超出单次上限,请把「每页频道数」调小后重试;当前日期与频道页已保留。</Alert.Description>
          </Alert>
        </div>
      ) : null}

      {/* 加载失败(非 409/422):可重试,不提示重新登录(FR-004;shared/ui 三态封装) */}
      {resource.status === 'error' && !resource.dateExpired && !resource.windowTooLarge ? (
        <RetryableAlert
          title="节目单加载失败"
          description="服务暂时不可用,可以重试。"
          onRetry={resource.retry}
        />
      ) : null}

      {/* 顶部控制区 + 节目墙 = 同一张卡片(产品要求:日期条与时间轴是一个整体) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-surface shadow-xs">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-3 py-2">
        <h1 className="sr-only">节目单</h1>
        <div className="min-w-0 flex-1 basis-full sm:basis-48">
          {data !== null ? (
            <GuideDateTabs
              allowedDates={data.allowedDates}
              timezone={timezone}
              selected={url.date ?? undefined}
              onSelect={selectDate}
            />
          ) : (
            <span className="text-sm text-muted" role="status">
              正在加载日期…
            </span>
          )}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {/* Phase 2B:本地关键词过滤(频道名即时过滤;清空恢复全量) */}
          <SearchField
            className="w-40 lg:w-48"
            value={localFilter}
            onChange={(value) => {
              setLocalFilter(value);
              resetChannelPage();
            }}
            aria-label="过滤频道"
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="过滤频道…" />
            </SearchField.Group>
          </SearchField>
          {url.view === 'wall' ? (
            <Button size="sm" variant="ghost" isIconOnly aria-label="前两小时" isDisabled={data === null} onPress={() => moveTimeline(-1)}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onPress={goNow} aria-label={url.view === 'wall' ? '回到当前时间' : undefined}>
            回到现在
          </Button>
          {url.view === 'wall' ? (
            <Button size="sm" variant="ghost" isIconOnly aria-label="后两小时" isDisabled={data === null} onPress={() => moveTimeline(1)}>
              <ChevronRight aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <Button size="sm" variant={customChannels ? 'secondary' : 'ghost'} aria-label="显示与筛选"
            data-testid="guide-filter-button" onPress={() => setFilterOpen(true)}>
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            <span className="max-w-32 truncate sm:max-w-56">{[channelGroup, filterFavorites ? '仅收藏' : null, sortByName ? '名称排序' : null].filter(Boolean).join(' · ') || '筛选'}</span>
            {customChannels && selectedChannels !== undefined ? <span className="text-muted">{totalChannels} 个频道</span> : null}
          </Button>
        </div>
        </header>

        {/* Phase 3(0016):节目类型筛选条(无分类时优雅隐藏不占位) */}
        {guideCategories.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border/40 px-3 py-1.5" data-testid="guide-category-filter">
            <Chip
              size="sm"
              variant={categoryFilter === null ? 'primary' : 'soft'}
              className="cursor-pointer"
              onClick={() => { setCategoryFilter(null); resetChannelPage(); }}
            >
              全部
            </Chip>
            {guideCategories.map((cat) => (
              <Chip
                key={cat}
                size="sm"
                variant={categoryFilter === cat ? 'primary' : 'soft'}
                className="cursor-pointer"
                onClick={() => { setCategoryFilter(cat); resetChannelPage(); }}
              >
                {cat}
              </Chip>
            ))}
          </div>
        ) : null}

        {/* 节目墙(同一 GuideWindow 响应);详情为右侧抽屉(portal,不影响排版) */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {customChannels && selectedChannels === undefined && (directory.isError || guideFavorites.isError) ? (
            <p role="status" className="p-6 text-center text-sm text-muted">筛选加载失败，请打开筛选面板重试</p>
          ) : resource.isLoading || (customChannels && selectedChannels === undefined) ? (
            <div role="status" className="flex flex-col gap-3 py-8">
              <p className="text-center text-sm text-muted">正在加载节目单…</p>
              <div className="flex flex-col gap-2" aria-hidden="true">
                {Array.from({ length: 4 }, (_, row) => (
                  <div key={row} className="flex items-center gap-3">
                    <Skeleton className="size-8 shrink-0 rounded-md" />
                    <Skeleton className="h-8 min-w-0 flex-1 rounded-md" />
                  </div>
                ))}
              </div>
            </div>
          ) : customChannels && selectedChannels?.length === 0 ? (
            <p role="status" className="p-6 text-center text-sm text-muted">没有符合条件的频道</p>
          ) : visibleWindow !== null ? (
            <GuideScrollContainer
              ariaLabel="节目墙"
              describedById="guide-window-title"
              containerRef={scrollRef}
              autoPosition={autoPosition}
              flush
              fillHeight
            >
              {url.view === 'wall' ? (
                <GuideWall
                  data={visibleWindow}
                  focusSignal={navSeq}
                  selectedKey={detail?.programme?.key ?? null}
                  onSelectProgramme={onOpenProgramme}
                  onPlayChannel={onPlayChannel}
                  onGoNow={goNow}
            favoriteIds={favoriteIds}
            nextDay={nextDayResource.data ?? null}
            prevDay={prevDayResource.data ?? null}
            hasPrevDay={prevDate !== undefined && prevDate !== ''}
            hasNextDay={nextDate !== undefined && nextDate !== ''}
                />
              ) : (
                <GuideChannelList
                  data={visibleWindow}
                  selectedKey={detail?.programme?.key ?? null}
                  onSelectProgramme={onOpenProgramme}
                  onPlayChannel={onPlayChannel}
                  favoriteIds={favoriteIds}
                />
              )}
            </GuideScrollContainer>
          ) : resource.status === 'ready' ? (
            <p className="py-10 text-center text-sm text-muted" role="status">
              暂无节目数据
            </p>
          ) : null}
          {windowLabel !== undefined ? <span className="hmp-sr-only">{`当前窗口 ${windowLabel}`}</span> : null}
        </div>
      </div>

      {/* 显示与筛选抽屉(参照参考页右侧筛选抽屉):视图/每页频道数/频道分页收拢于此。
          交互逻辑与既有测试契约(aria-label/可访问名/testid/选项文案)零改动,仅换容器。
          频道分页仅在「频道数 > 每页频道数」(存在第 2 页)时出现——单页时自动隐藏,
          避免恒置灰的死控件;URL 契约(channelPage/pageSize)不受影响,旧链接仍恢复。 */}
      <Drawer.Backdrop
        isOpen={filterOpen}
        onOpenChange={(next) => {
          setFilterOpen(next);
        }}
      >
        <Drawer.Content placement="right">
          <Drawer.Dialog aria-label="显示与筛选" className="w-80">
            <Drawer.CloseTrigger />
            <Drawer.Header>
              <Drawer.Heading className="text-base font-semibold">显示与筛选</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>
              <div className="flex flex-col gap-5">
                <SearchField value={channelSearch} onChange={setChannelSearch}>
                  <Label>搜频道</Label>
                  <SearchField.Group>
                    <SearchField.SearchIcon />
                    <SearchField.Input placeholder="输入频道名称" />
                    <SearchField.ClearButton />
                  </SearchField.Group>
                </SearchField>
                {directory.isError || (filterFavorites && guideFavorites.isError) ? (
                  <RetryableAlert title="频道列表加载失败" onRetry={() => {
                    void directory.refetch();
                    if (filterFavorites) void guideFavorites.refetch();
                  }} />
                ) : null}
                {searchTerm !== '' && selectedChannels !== undefined ? (
                  <div className="max-h-48 overflow-y-auto">
                    {channelMatches.length > 0 ? channelMatches.map(({ channel, index }) => (
                      <Button key={channel.id} variant="ghost" className="w-full justify-start" onPress={() => locateChannel(index, channel.id)}>
                        {channel.title}
                      </Button>
                    )) : <p className="text-sm text-muted">未找到频道</p>}
                  </div>
                ) : null}
                {directory.isFetching && directory.data === undefined ? (
                  <p role="status" className="text-sm text-muted">正在加载频道列表…</p>
                ) : null}
                {activeProfileId !== null ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={filterFavorites} onChange={(event) => {
                      setFavoriteOnly(event.currentTarget.checked);
                      resetChannelPage();
                    }} />
                    仅收藏
                  </label>
                ) : null}
                <label className="flex flex-col gap-1.5 text-sm">
                  频道分类
                  <select className="rounded-lg border border-border bg-surface px-2 py-2" value={channelGroup ?? ''} onChange={(event) => {
                    setChannelGroup(event.currentTarget.value || null);
                    resetChannelPage();
                  }}>
                    <option value="">全部分类</option>
                    {groups.map(([group, count]) => <option key={group} value={group}>{group}（{count}）</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                  频道排序
                  <select className="rounded-lg border border-border bg-surface px-2 py-2" value={sortByName ? 'name' : 'default'} onChange={(event) => {
                    setSortByName(event.currentTarget.value === 'name');
                    resetChannelPage();
                  }}>
                    <option value="default">默认顺序</option>
                    <option value="name">按名称（数字自然顺序）</option>
                  </select>
                </label>
                {/* T014:视图 Select(view 写/删 URL 参数)。
                    外层说明文字用 <span>:触发器是按钮,label 包裹会二次触发按压。 */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm text-muted">视图</span>
                  <Select
                    aria-label="视图模式"
                    selectedKey={url.view}
                    onSelectionChange={(key) => {
                      if (key === null) {
                        return;
                      }
                      const next = String(key);
                      updateParams((params) => {
                        if (next === 'list') {
                          params.set('view', 'list');
                        } else {
                          params.delete('view');
                        }
                      });
                    }}
                  >
                    <Select.Trigger data-testid="guide-view-select">
                      <Select.Value />
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {VIEWS.map((view) => (
                          <ListBox.Item key={view} id={view} textValue={view === 'wall' ? '节目墙' : '按频道列表'}>
                            {view === 'wall' ? '节目墙' : '按频道列表'}
                          </ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm text-muted">每页频道数</span>
                  <Select
                    aria-label="每页频道数"
                    selectedKey={String(url.pageSize)}
                    onSelectionChange={(key) => {
                      if (key === null) {
                        return;
                      }
                      const next = String(key);
                      updateParams((params) => {
                        if (next === '20') {
                          params.delete('pageSize');
                        } else {
                          params.set('pageSize', next);
                        }
                        params.delete('channelPage');
                      });
                    }}
                  >
                    <Select.Trigger data-testid="guide-page-size-select">
                      <Select.Value />
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {PAGE_SIZES.map((size) => (
                          <ListBox.Item key={size} id={String(size)} textValue={String(size)}>
                            {size}
                          </ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </div>
                {data !== null && totalChannels > url.pageSize ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm text-muted">频道分页</span>
                    <div className="flex items-center gap-1">
                      {/* 翻页后自动关抽屉:墙内容重新可聚焦,FR-044 焦点锚
                          (#guide-window-title)才能落位(抽屉打开期间墙是 inert)。 */}
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={url.channelPage === 1}
                        onPress={() => {
                          changePage(-1);
                          setFilterOpen(false);
                        }}
                        aria-label="上一页"
                      >
                        ‹ 上一页
                      </Button>
                      <span className="hmp-tabular-nums text-xs text-muted">
                        {`频道 ${channelRangeStart}–${channelRangeEnd},共 ${totalChannels}`}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={!hasMoreChannels}
                        onPress={() => {
                          changePage(1);
                          setFilterOpen(false);
                        }}
                        aria-label="下一页"
                      >
                        下一页 ›
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>

        {/* T022:共享详情面板(与直播首页三区同一组件,FR-013);宿主按 serverNow 裁决
            四状态;动作回调无参,频道身份(mediaId)由宿主闭包持有(§1.4 频道语义) */}
        <ProgrammeDetailPanel
          open={detail !== null}
          channel={{ name: detail?.channelTitle ?? '', logo: null, posterRef: detail?.posterRef ?? null }}
          programme={
            detail === null
              ? null
              : {
                  title: detail.programme?.title ?? '',
                  description: detail.programme?.description ?? null,
                  posterRef: detail.programme?.posterRef ?? null,
                  start: detail.programme?.startsAt ?? '',
                  end: detail.programme?.endsAt ?? '',
                }
          }
          status={deriveProgrammeStatus(detail?.programme ?? null, serverNowMs() ?? (data !== null ? Date.parse(data.now) : null))}
          timezone={timezone}
          source="guide"
          onPlay={() => {
            const target = detail;
            if (target === null) {
              return;
            }
            // 「播放当前频道」= 该频道当前直播(频道语义,FR-017 后半);
            // 先撤详情面板再经 usePlayAction 统一发起(登录模态不与本面板并行,§6.3)
            closeDetail('restore');
            onPlayChannel(target.mediaId, target.channelTitle);
          }}
          favorited={detailFavorited}
          onFavorite={() => {
            const target = detail;
            if (target === null) {
              return;
            }
            if (activeProfileId === null) {
              // 游客/未选档:收藏语义 = 登录引导(ui.md §1.5),零 /me 请求;
              // 先撤面板再开统一登录面(returnTo 原地,完成/取消都回节目单)
              closeDetail('restore');
              startLogin(`${location.pathname}${location.search}`);
              return;
            }
            // 已选档:按当前收藏态切换(PUT/DELETE),不触发播放(§1.5);
            // 在途去重 + 成功 toast,面板按钮同步显示「已收藏/收藏频道」
            if (favoriteToggle.isPending) {
              return;
            }
            const next = !detailFavorited;
            favoriteToggle.mutate(next, {
              onSuccess: () => {
                toast.success(next ? `已收藏 ${target.channelTitle}` : `已取消收藏 ${target.channelTitle}`);
              },
            });
          }}
          onClose={() => {
            closeDetail('restore');
          }}
        />

      {selectedDate !== undefined ? <span className="hmp-sr-only">{`当前日期 ${selectedDate}`}</span> : null}
    </div>
  );
}
