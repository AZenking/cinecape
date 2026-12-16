/**
 * ProfileAvatarBar —— 内容策略与成员管理共用的档案头像选择栏。
 *
 * 交互契约:
 * - 选中项头像明显更大(lg),其余始终为小号(md);每一项占固定宽度,
 *   列表顺序严格等于服务端顺序,不因选中项重排;
 * - 选中项自动**精确居中**:滚动容器左右各留 `calc(50% - 单项一半)` 的内边距,
 *   首项/末项同样能停在正中(选中变化只改 scrollLeft,不改变选中以外状态);
 * - 点击 / 键盘(Enter、Space;原生 button 语义)选中;←/→ 移动焦点,Home/End
 *   到首尾(仅移动焦点,再 Enter 才切换,浏览过程不会意外切换);
 * - 横向滚动只是浏览:滚动事件不产生任何选中变化(组件不监听 scroll);
 * - 每个按钮保留姓名、「主档案」「已停用」标记,选中态用 `aria-pressed` 与
 *   可见边框/尺寸共同表达(不只靠颜色)。
 *
 * 可访问性:容器 `role="group"` + 可读名;按钮可读名包含姓名与身份后缀,装饰性
 * 头像本身 aria-hidden(ProfileAvatar 约定)。
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { profileAvatarColor, ProfileAvatar } from './profile-avatar';

export interface AvatarBarProfile {
  readonly id: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly type: 'adult' | 'child';
  readonly isMain: boolean;
  readonly status: 'active' | 'disabled';
}

export interface ProfileAvatarBarProps {
  readonly profiles: readonly AvatarBarProfile[];
  readonly selectedId: string | null;
  readonly onSelect: (profileId: string) => void;
  /** 保存/切换在途时禁用全部按钮(避免切换与保存竞态) */
  readonly isDisabled?: boolean;
  readonly ariaLabel?: string;
}

/**
 * 单项固定宽度(`w-24` = 6rem):让「选中项居中」与「首尾居中」都可由
 * 容器的 `padding-inline: calc(50% - 3rem)` 精确保证,不依赖运行时测量。
 * 选中头像 5rem、未选中 2.5rem,尺寸差本身即选中提示。
 */
const ITEM_WIDTH_PX = 96;
export const AVATAR_BAR_ITEM_WIDTH_CLASS = 'w-24';
export const AVATAR_BAR_INLINE_PADDING_CLASS = 'px-[calc(50%-3rem)]';

/**
 * 精确居中所需的 scrollLeft(纯函数,便于两端场景单测):
 * 首项选中时 offsetLeft 恰为左侧内边距(视口一半 - 单项一半)→ 目标为 0;
 * 末项选中时右侧同宽内边距保证目标恰为可滚动上限。
 */
export function avatarBarCenterScrollLeft(input: {
  readonly itemOffsetLeft: number;
  readonly itemWidth: number;
  readonly viewportWidth: number;
}): number {
  return Math.max(0, input.itemOffsetLeft + input.itemWidth / 2 - input.viewportWidth / 2);
}

function suffixOf(profile: AvatarBarProfile): string {
  // 名称本身已含标记文本时(如名为「主档案」的主档案)不重复朗读
  const markers = [
    ...(profile.isMain ? ['主档案'] : []),
    ...(profile.status === 'active' ? [] : ['已停用']),
  ].filter((marker) => !profile.name.includes(marker));
  return markers.length === 0 ? '' : ` · ${markers.join(' · ')}`;
}

export function ProfileAvatarBar({
  profiles,
  selectedId,
  onSelect,
  isDisabled = false,
  ariaLabel = '选择档案',
}: ProfileAvatarBarProps): ReactNode {
  const scrollerRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());

  // 选中变化 / 列表变化后把选中项滚到正中;仅读布局 + 写 scrollLeft,不触发选中。
  useEffect(() => {
    if (selectedId === null) {
      return;
    }
    const scroller = scrollerRef.current;
    const item = itemRefs.current.get(selectedId);
    if (scroller === null || item === undefined) {
      return;
    }
    // 用 getBoundingClientRect 表达「内容坐标」,不依赖 offsetLeft 的坐标基准:
    // 内容左缘 = 屏幕左缘差(去掉边框) + 当前 scrollLeft;视口宽取 clientWidth
    // (内容区 + 内边距,不含边框与滚动条),两者同基准,首/末项都能落在正中。
    const itemRect = item.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const viewportWidth = scroller.clientWidth;
    if (viewportWidth <= 0 || itemRect.width <= 0) {
      return; // 无布局环境(如 jsdom):没有可居中的几何,跳过写入
    }
    const borderLeft = Number.parseFloat(getComputedStyle(scroller).borderLeftWidth) || 0;
    const target = avatarBarCenterScrollLeft({
      itemOffsetLeft: itemRect.left - scrollerRect.left - borderLeft + scroller.scrollLeft,
      itemWidth: itemRect.width || ITEM_WIDTH_PX,
      viewportWidth,
    });
    if (typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ left: target, behavior: 'smooth' });
      return;
    }
    scroller.scrollLeft = target;
  }, [selectedId, profiles.length]);

  const moveFocus = (from: number, delta: number | 'first' | 'last'): void => {
    if (profiles.length === 0) {
      return;
    }
    const nextIndex =
      delta === 'first'
        ? 0
        : delta === 'last'
          ? profiles.length - 1
          : Math.min(profiles.length - 1, Math.max(0, from + delta));
    const next = profiles[nextIndex];
    if (next !== undefined) {
      itemRefs.current.get(next.id)?.focus();
    }
  };

  return (
    <div role="group" aria-label={ariaLabel} className="relative w-full" data-testid="profile-avatar-bar">
      <ul
        ref={scrollerRef}
        data-testid="profile-list"
        className={`relative flex w-full items-end gap-4 overflow-x-auto overscroll-x-contain py-2 [scrollbar-width:thin] ${AVATAR_BAR_INLINE_PADDING_CLASS}`}
      >
        {profiles.map((profile, index) => {
          const selected = profile.id === selectedId;
          return (
            <li key={profile.id} className="flex shrink-0 flex-col items-center">
              <button
                type="button"
                ref={(node) => {
                  if (node === null) {
                    itemRefs.current.delete(profile.id);
                  } else {
                    itemRefs.current.set(profile.id, node);
                  }
                }}
                aria-label={`${profile.name}${suffixOf(profile)}`}
                aria-pressed={selected}
                disabled={isDisabled}
                data-testid={`avatar-bar-${profile.id}`}
                data-selected={selected ? 'true' : undefined}
                className={`flex ${AVATAR_BAR_ITEM_WIDTH_CLASS} flex-col items-center gap-1 rounded-2xl px-1 pb-1 pt-2 outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected ? 'bg-accent/10' : 'hover:bg-foreground/[0.04]'
                }`}
                onClick={() => {
                  if (!isDisabled && !selected) {
                    onSelect(profile.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    moveFocus(index, -1);
                  } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    moveFocus(index, 1);
                  } else if (event.key === 'Home') {
                    event.preventDefault();
                    moveFocus(index, 'first');
                  } else if (event.key === 'End') {
                    event.preventDefault();
                    moveFocus(index, 'last');
                  }
                }}
              >
                <span className="flex h-20 items-center justify-center">
                  <ProfileAvatar
                    avatar={profile.avatar}
                    name={profile.name}
                    color={profileAvatarColor(profile)}
                    size={selected ? 'lg' : 'md'}
                    className={selected ? 'ring-2 ring-accent/60 ring-offset-2 ring-offset-surface' : undefined}
                  />
                </span>
                <span
                  className={`max-w-full truncate text-xs leading-4 ${
                    selected ? 'font-medium text-foreground' : 'text-muted'
                  }`}
                  title={profile.name}
                >
                  {profile.name}
                </span>
                {profile.isMain || profile.status !== 'active' ? (
                  <span className="text-2xs leading-3 text-muted">
                    {profile.isMain ? '主档案' : ''}
                    {profile.isMain && profile.status !== 'active' ? ' · ' : ''}
                    {profile.status !== 'active' ? '已停用' : ''}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}