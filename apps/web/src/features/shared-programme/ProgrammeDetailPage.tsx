import { useState, type ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Play, Star } from 'lucide-react';
import type { GuideWindowDto, PublicMediaDto } from '@hmp/shared';
import { formatDayInZone, formatRangeInZone } from '../live/live-format';
import { fetchGuideWindow } from '../epg/useGuideWindow';
import { useServerNow } from '../../shared/time/use-server-now';
import { usePlayAction } from '../playback/use-play-action';
import { useSession } from '../../app/session-provider';
import { useAuthAction } from '../../app/action-coordinator';
import { publicFetch } from '../../shared/fetch';
import { useAppQuery } from '../../shared/query/hooks';
import { queryKeys } from '../../shared/query/keys';
import { useFavoriteState, useFavoriteToggleMutation } from '../favorites/use-favorites';
import { useAppToast } from '../../shared/ui';
import { ProgrammePoster } from './programme-poster';

export interface ProgrammeDetailNavState {
  readonly channelTitle: string;
  readonly channelPosterRef: string | null;
  readonly timezone: string;
  readonly programme: {
    readonly title: string;
    readonly description: string | null;
    readonly posterRef: string | null;
    readonly startsAt: string;
    readonly endsAt: string;
  } | null;
}

function ProgrammeSynopsis({ description }: { readonly description: string }): ReactNode {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-5 max-w-xl">
      <p className={`whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90 ${expanded ? '' : 'line-clamp-3'}`}>
        {description}
      </p>
      {description.length > 75 || description.split('\n').length > 3 ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 h-auto min-h-8 px-0 text-foreground/90 underline"
          aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
        >
          {expanded ? '收起简介' : '更多简介'}
        </Button>
      ) : null}
    </div>
  );
}

export function ProgrammeDetailPage(): ReactNode {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const mediaId = useParams().channelId ?? '';
  const { play } = usePlayAction();
  const session = useSession();
  const { startLogin } = useAuthAction();
  const toast = useAppToast();
  const { nowMs } = useServerNow();
  const state = (location.state ?? null) as ProgrammeDetailNavState | null;
  const selectedStart = searchParams.get('start') ?? state?.programme?.startsAt ?? null;
  const date = searchParams.get('date') ?? undefined;
  const guideQuery = { channelIds: mediaId, date, page: 1, pageSize: 1 };

  const guide = useAppQuery<GuideWindowDto>({
    domain: 'public',
    queryKey: queryKeys.public.guide(guideQuery),
    queryFn: ({ signal }) => fetchGuideWindow(guideQuery, signal),
    enabled: mediaId !== '',
  });
  const guideData = guide.data;
  const row = guideData?.channels.find(({ media }) => media.id === mediaId);
  const nextDate = guideData?.allowedDates.find((day) => day > guideData.date);
  const nextGuideQuery = { ...guideQuery, date: nextDate };
  const nextGuide = useAppQuery<GuideWindowDto>({
    domain: 'public',
    queryKey: queryKeys.public.guide(nextGuideQuery),
    queryFn: ({ signal }) => fetchGuideWindow(nextGuideQuery, signal),
    enabled: row !== undefined && nextDate !== undefined,
  });
  const channel = useAppQuery<PublicMediaDto>({
    domain: 'public',
    queryKey: queryKeys.public.media(mediaId),
    queryFn: ({ signal }) => publicFetch<PublicMediaDto>(`/public/media/${encodeURIComponent(mediaId)}`, { signal }),
    enabled: mediaId !== '' && row === undefined && !guide.isPending,
  });

  const media = row?.media ?? channel.data;
  const channelTitle = media?.title ?? state?.channelTitle ?? '';
  const channelPosterRef = media ? media.posterRef : state?.channelPosterRef;
  const timezone = guide.data?.timezone ?? state?.timezone ?? 'UTC';
  const now = nowMs ?? (guide.data ? Date.parse(guide.data.now) : Date.now());
  const schedule = row?.programmes ?? [];
  const programme = selectedStart === null
    ? schedule.find((item) => Date.parse(item.startsAt) <= now && now < Date.parse(item.endsAt))
      ?? schedule.find((item) => Date.parse(item.startsAt) > now)
      ?? null
    : schedule.find((item) => item.startsAt === selectedStart)
      ?? (state?.programme?.startsAt === selectedStart ? state.programme : null);
  const startsAt = Date.parse(programme?.startsAt ?? '');
  const endsAt = Date.parse(programme?.endsAt ?? '');
  const duration = endsAt - startsAt;
  const hasTime = Number.isFinite(duration) && duration > 0;
  const isLive = hasTime && startsAt <= now && now < endsAt;
  const status = !hasTime ? null : isLive ? '正在直播' : now < startsAt ? '即将开始' : '已结束';
  const timeLabel = programme && hasTime
    ? `${formatDayInZone(programme.startsAt, timezone)} · ${formatRangeInZone(programme.startsAt, programme.endsAt, timezone)}`
    : null;
  const nextSchedule = nextDate === undefined ? [] : nextGuide.data?.channels.find((entry) => entry.media.id === mediaId)?.programmes ?? [];
  const later = [...new Map([...schedule, ...nextSchedule].map((item) => [item.key, item])).values()]
    .filter((item) => Date.parse(item.startsAt) >= Math.max(now, Number.isFinite(endsAt) ? endsAt : now))
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))
    .slice(0, 5);
  const activeProfileId = session.status === 'authenticated' ? (session.session?.activeProfile?.id ?? null) : null;
  const favorited = useFavoriteState(activeProfileId, mediaId || null, channelTitle !== '');
  const available = media ? media.availability === 'available' && media.type === 'channel' : state !== null;
  const favoriteToggle = useFavoriteToggleMutation(activeProfileId, { id: mediaId, title: channelTitle, unavailable: !available });

  if (!channelTitle || (media && media.type !== 'channel')) {
    const loading = mediaId !== '' && (guide.isPending || (row === undefined && channel.isPending));
    return (
      <section className="mx-auto w-full max-w-6xl py-16">
        <h1 className="text-xl font-semibold">{loading ? '正在加载节目详情…' : '无法加载频道'}</h1>
        {!loading && channel.isError ? (
          <Button className="mt-4" variant="secondary" onPress={() => { void guide.refetch(); void channel.refetch(); }}>
            重试
          </Button>
        ) : null}
      </section>
    );
  }

  return (
    <article className="mx-auto w-full max-w-[96rem]">
      <div className="relative isolate flex min-h-[26rem] items-end overflow-hidden rounded-2xl bg-background text-foreground">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-64 overflow-hidden bg-surface-secondary md:inset-y-0 md:left-auto md:h-full md:w-3/4">
          {channelPosterRef ? (
            <img src={`/api/public/media/logos/${encodeURIComponent(channelPosterRef)}`} alt=""
              className="absolute right-[14%] top-[18%] h-1/2 w-1/2 object-contain opacity-35"
              key={channelPosterRef} onError={(event) => { event.currentTarget.hidden = true; }} />
          ) : null}
          <ProgrammePoster posterRef={programme?.posterRef ?? null} title={programme?.title ?? ''}
            className="absolute inset-0 h-full w-full object-cover object-center" />
          <div className="absolute inset-0 bg-linear-to-t from-background via-background/55 to-transparent" />
          <div className="absolute inset-0 hidden bg-linear-to-r from-background via-background/65 to-transparent md:block" />
        </div>
        <div className="w-full min-w-0 px-5 pb-8 pt-36 sm:px-10 md:py-12 lg:px-14">
          <h1 className="max-w-3xl break-words font-serif text-4xl font-semibold leading-tight sm:text-5xl lg:text-7xl">
            {programme?.title ?? channelTitle}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-foreground/90">
            {status ? (
              <Badge
                className={`h-auto px-1 py-0 ${
                  isLive
                    ? 'bg-success-soft text-success-soft-foreground'
                    : status === '即将开始'
                      ? 'bg-warning-soft text-warning-soft-foreground'
                      : 'bg-default-soft text-default-soft-foreground'
                }`}
              >
                <span className="px-0.5">{status}</span>
              </Badge>
            ) : null}
            {programme ? <span>{channelTitle}</span> : null}
            {timeLabel ? <span className="tabular-nums">{timeLabel}</span> : null}
          </div>
          {isLive ? (
            <div className="mt-3 flex max-w-md items-center gap-3">
              <Progress
                aria-label="直播进度"
                value={100 * (now - startsAt) / duration}
                className="w-full min-w-0 flex-1 [&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-track]]:rounded-sm [&_[data-slot=progress-track]]:bg-default"
              />
              <span className="shrink-0 text-sm text-foreground/80">还剩 {Math.ceil((endsAt - now) / 60_000)} 分钟</span>
            </div>
          ) : null}
          {programme?.description ? <ProgrammeSynopsis key={programme.startsAt} description={programme.description} /> : null}
          {!programme ? (
            <div className="mt-4">
              <p className="text-sm text-foreground/80">
                {guide.isPending ? '正在加载节目单…' : guide.isError ? '暂时无法加载节目单' : selectedStart ? '未找到该时段的节目' : '暂无节目单'}
              </p>
              {guide.isError ? <Button variant="ghost" size="sm" className="mt-2" onPress={() => { void guide.refetch(); }}>重试节目单</Button> : null}
            </div>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-3">
            {available ? (
              <Button variant="default" onPress={() => play({ mediaId, title: channelTitle, startMode: 'beginning', posterRef: channelPosterRef })}>
                <Play aria-hidden="true" className="size-4 fill-current" />
                {isLive ? '观看直播' : '播放当前频道'}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              aria-pressed={favorited}
              isDisabled={favoriteToggle.isPending}
              onPress={() => {
                if (activeProfileId === null) {
                  startLogin(`${location.pathname}${location.search}`);
                  return;
                }
                favoriteToggle.mutate(!favorited, {
                  onSuccess: () => toast.success(favorited ? `已取消收藏 ${channelTitle}` : `已收藏 ${channelTitle}`),
                });
              }}
            >
              <Star aria-hidden="true" className={`size-4 ${favorited ? 'fill-current text-accent' : ''}`} />
              {favorited ? '已收藏频道' : '收藏频道'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-8 px-1 py-8 sm:px-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16 lg:px-14">
        <section className="border-t border-border pt-5">
          <h2 className="mb-4 text-lg font-semibold">节目详情</h2>
          <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">频道</dt><dd>{channelTitle}</dd>
            {timeLabel ? <><dt className="text-muted">播出时间</dt><dd className="tabular-nums">{timeLabel}</dd></> : null}
            {hasTime ? <><dt className="text-muted">时长</dt><dd>{Math.max(1, Math.round(duration / 60_000))} 分钟</dd></> : null}
          </dl>
        </section>
        {later.length > 0 ? (
          <section className="border-t border-border pt-5">
            <h2 className="mb-2 text-lg font-semibold">频道接下来播出</h2>
            <ul className="divide-y divide-border">
              {later.map((item) => (
                <li key={item.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 py-3 text-sm">
                  <span className="tabular-nums text-muted">
                    {formatDayInZone(item.startsAt, timezone)} · {formatRangeInZone(item.startsAt, item.endsAt, timezone)}
                  </span>
                  <span className="break-words">{item.title}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </article>
  );
}
