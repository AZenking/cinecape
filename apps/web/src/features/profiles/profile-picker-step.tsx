/**
 * 选档列表步骤(T042,FR-008):横向头像磁贴选档器。
 * - 登录会话的 ProfileSummary 投影;禁用档案置灰不可选(带禁用理由);
 * - 加载/失败/空三态自足实现;
 * - 点击头像磁贴直接触发 onPick(受 PIN 保护的档案由父层协调器进入 selectionPin);
 * - 多档案横向平滑滚动,仅溢出时显示边缘渐隐与左右步进按钮;
 * - 数据访问(T026):经 profiles-api(privateFetch 档,会话作用域)挂载即取,不入共享查询缓存。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ScrollShadow } from '@/components/ui/scroll-shadow';
import { Spinner } from '@/components/ui/spinner';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useOptionalSession } from '../../app/session-provider';
import type { ProfileSummary } from '../../app/session-types';
import { isAbortError, isFetchApiError } from '../../shared/fetch';
import { fetchSelectableProfiles } from './profiles-api';
import { ProfileAvatar } from './profile-avatar';

export interface ProfilePickerStepProps {
  /** 选中档案(无论是否 PIN 保护;受保护档案由协调器进入 selectionPin) */
  onPick: (profile: ProfileSummary) => void;
  onCancel: () => void;
}

export interface ProfileCardMeta {
  disabled: boolean;
  isCurrent: boolean;
  roleColor: 'accent' | 'warning' | 'default';
  roleLabel: '主档案' | '儿童' | '成人';
  badgeText: string;
  initial: string;
}

function extractFirstGrapheme(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return 'P';
  }
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    for (const { segment } of segmenter.segment(trimmed)) {
      return segment.toLocaleUpperCase();
    }
  }
  return Array.from(trimmed)[0]?.toLocaleUpperCase() ?? 'P';
}

function focusBoundaryFallback(
  scroller: HTMLDivElement,
  direction: 'start' | 'end',
  oppositeArrow: HTMLButtonElement | null,
): void {
  const enabledButtons = Array.from(
    scroller.querySelectorAll<HTMLButtonElement>('ul[aria-label="档案列表"] button:not(:disabled)'),
  );
  const scrollerRect = scroller.getBoundingClientRect();
  const visibleButtons =
    scrollerRect.width > 0
      ? enabledButtons.filter((button) => {
          const btnRect = button.getBoundingClientRect();
          return btnRect.right > scrollerRect.left && btnRect.left < scrollerRect.right;
        })
      : enabledButtons;

  const candidates = visibleButtons.length > 0 ? visibleButtons : enabledButtons;
  const target =
    candidates.length > 0
      ? direction === 'start'
        ? candidates[0]
        : candidates[candidates.length - 1]
      : oppositeArrow;
  target?.focus({ preventScroll: true });
}

export function describeProfileCard(
  profile: ProfileSummary,
  activeProfileId: string | null,
): ProfileCardMeta {
  const disabled = profile.status !== 'active';
  const isCurrent = !disabled && activeProfileId !== null && profile.id === activeProfileId;
  const roleColor: 'accent' | 'warning' | 'default' = profile.isMain
    ? 'accent'
    : profile.type === 'child'
      ? 'warning'
      : 'default';
  const roleLabel: '主档案' | '儿童' | '成人' = profile.isMain
    ? '主档案'
    : profile.type === 'child'
      ? '儿童'
      : '成人';
  const badgeText = disabled ? '已停用' : roleLabel;
  const initial = extractFirstGrapheme(profile.name);

  return { disabled, isCurrent, roleColor, roleLabel, badgeText, initial };
}

export function ProfilePickerStep({ onPick, onCancel }: ProfilePickerStepProps): ReactNode {
  const activeProfileId = useOptionalSession()?.session?.activeProfile?.id ?? null;
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const leftArrowRef = useRef<HTMLButtonElement | null>(null);
  const rightArrowRef = useRef<HTMLButtonElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // T026:经 profiles-api 统一选档列表端点(privateFetch 档,会话作用域)
      const items = await fetchSelectableProfiles();
      setProfiles(items);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(
        isFetchApiError(err) && err.status === 401
          ? '登录状态已失效,请重新登录'
          : '选档列表加载失败,请重试',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateScrollState = useCallback((): void => {
    const element = scrollerRef.current;
    if (element === null) {
      setCanLeft(false);
      setCanRight(false);
      return;
    }
    const maxScroll = element.scrollWidth - element.clientWidth;
    const nextLeft = element.scrollLeft > 1;
    const nextRight = maxScroll > 1 && element.scrollLeft < maxScroll - 1;
    if (
      !nextLeft &&
      leftArrowRef.current !== null &&
      leftArrowRef.current.contains(document.activeElement)
    ) {
      focusBoundaryFallback(element, 'start', nextRight ? rightArrowRef.current : null);
    } else if (
      !nextRight &&
      rightArrowRef.current !== null &&
      rightArrowRef.current.contains(document.activeElement)
    ) {
      focusBoundaryFallback(element, 'end', nextLeft ? leftArrowRef.current : null);
    }
    setCanLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  useEffect(() => {
    updateScrollState();
    const element = scrollerRef.current;
    if (element === null) {
      return;
    }
    element.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollState);
      observer.observe(element);
    }
    return () => {
      element.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
      observer?.disconnect();
    };
  }, [profiles, updateScrollState]);

  const scrollByPage = useCallback((direction: -1 | 1): void => {
    const element = scrollerRef.current;
    if (element === null) {
      return;
    }
    let behavior: ScrollBehavior = 'smooth';
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        behavior = 'auto';
      }
    } catch {
      // matchMedia 不可用时保留平滑滚动(纯体验降级,不影响功能)
    }
    element.scrollBy?.({ left: direction * element.clientWidth * 0.8, behavior });
  }, []);

  const hasActivePinProfile =
    profiles !== null && profiles.some((profile) => profile.pinProtected && profile.status === 'active');

  return (
    <div className="flex flex-col gap-4">
      {loading && profiles === null ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted" role="status">
          {/* 基线 HeroUI Spinner size="sm" = spinner--sm = size-4(16px);审查报告的 22px 是旋转包围盒(16√2),不改尺寸 */}
          <Spinner className="size-4 text-accent" aria-hidden="true" />
          正在加载档案…
        </div>
      ) : null}

      {error !== null ? (
        <div className="flex flex-col gap-3">
          <Alert variant="destructive">
            <AlertContent>
              <AlertTitle>无法加载选档列表</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </AlertContent>
          </Alert>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" className="text-foreground" onPress={onCancel}>
              取消
            </Button>
            <Button variant="default" size="sm" onPress={() => void load()}>
              重试
            </Button>
          </div>
        </div>
      ) : null}

      {profiles !== null && profiles.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">家庭内还没有档案。</p>
      ) : null}

      {profiles !== null && profiles.length > 0 ? (
        <div className="group/picker relative min-w-0">
          {canLeft ? (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-overlay to-transparent"
              />
              <Button
                ref={leftArrowRef}
                size="icon-sm"
                variant="secondary"
                aria-label="向左滚动档案列表"
                className="absolute left-0 top-14 z-20 -translate-y-1/2 rounded-full shadow-md"
                onPress={() => {
                  scrollByPage(-1);
                }}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </Button>
            </>
          ) : null}

          {canRight ? (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-overlay to-transparent"
              />
              <Button
                ref={rightArrowRef}
                size="icon-sm"
                variant="secondary"
                aria-label="向右滚动档案列表"
                className="absolute right-0 top-14 z-20 -translate-y-1/2 rounded-full shadow-md"
                onPress={() => {
                  scrollByPage(1);
                }}
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </Button>
            </>
          ) : null}

          <ScrollShadow
            ref={scrollerRef}
            orientation="horizontal"
            hideScrollBar
            className="snap-x snap-proximity py-3"
          >
            <ul className="flex w-max min-w-full justify-center gap-5 px-3" aria-label="档案列表">
              {profiles.map((profile) => {
                const meta = describeProfileCard(profile, activeProfileId);
                const avatarToneClass = meta.disabled
                  ? 'border-border/40 grayscale'
                  : meta.isCurrent
                    ? 'border-accent ring-2 ring-accent/25'
                    : 'border-border/60 group-hover:border-accent group-hover:scale-105';
                const nameToneClass = meta.disabled
                  ? 'text-muted'
                  : meta.isCurrent
                    ? 'text-accent'
                    : 'text-foreground group-hover:text-accent';

                return (
                  <li key={profile.id} className="shrink-0 snap-center">
                    <button
                      type="button"
                      disabled={meta.disabled}
                      aria-disabled={meta.disabled}
                      title={meta.disabled ? '该档案已停用,不可选择' : profile.name}
                      onClick={() => {
                        if (!meta.disabled) onPick(profile);
                      }}
                      className={`group flex w-28 flex-col items-center gap-2 rounded-2xl px-2 py-2.5 text-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                        meta.disabled
                          ? 'cursor-not-allowed opacity-50'
                          : 'cursor-pointer hover:bg-surface-secondary/60'
                      }`}
                    >
                      <span aria-hidden="true" className="relative inline-flex">
                        <span
                          className={`inline-flex rounded-full border-2 transition-transform duration-150 ${avatarToneClass}`}
                        >
                          <ProfileAvatar
                            avatar={profile.avatar}
                            name={profile.name}
                            color={meta.roleColor}
                            size="lg"
                          />
                        </span>
                        {profile.pinProtected ? (
                          <span className="absolute -bottom-0.5 -end-0.5 flex size-6 items-center justify-center rounded-full border-2 border-overlay bg-surface-tertiary text-foreground shadow-sm">
                            <Lock className="size-3" />
                          </span>
                        ) : null}
                      </span>

                      <span className={`hmp-truncate w-full text-sm font-medium ${nameToneClass}`}>
                        {profile.name}
                      </span>
                      <span className="hmp-truncate w-full text-xs text-muted">{meta.badgeText}</span>

                      {meta.disabled ? <span className="hmp-sr-only">{meta.roleLabel}</span> : null}
                      {profile.pinProtected ? <span className="hmp-sr-only">需要 PIN</span> : null}
                      {meta.isCurrent ? <span className="hmp-sr-only">当前档案</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </ScrollShadow>
        </div>
      ) : null}

      {profiles !== null ? (
        <div className="flex items-center justify-between gap-3">
          {profiles.length > 0 ? (
            <p className="text-sm text-muted">
              {hasActivePinProfile ? '点击头像切换，带锁档案需验证 PIN' : '点击头像即可切换'}
            </p>
          ) : (
            <span />
          )}
          <Button variant="secondary" size="sm" className="text-foreground" onPress={onCancel}>
            取消
          </Button>
        </div>
      ) : null}
    </div>
  );
}
