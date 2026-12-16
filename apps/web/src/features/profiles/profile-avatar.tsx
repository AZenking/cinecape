/**
 * ProfileAvatar —— 头像三态统一渲染（022-user-avatar, spec FR-005）。
 *
 * 单一事实源：`profile.avatar` 的四种取值（null / preset:<key> / 上传路径 / http(s)）
 * 在此收敛为三种呈现：
 * - 预置：语义色圆 + Lucide 图标（映射表见 ./avatar-presets.tsx）；
 * - 图片：同源上传路径或外部 URL，`object-cover` 圆形裁剪；
 * - 回退：姓名首字 + 角色语义色（主体/儿童/其他，与 013 我的档案既有口径一致）。
 *
 * 图片态用原生 `<img>` 承载而非 `AvatarImage`（约束 5 偏差记录，
 * 见 spec.md「Constitution Compliance」）：
 * - 原因与 014 `ChannelLogo` 同款：组件库图片层在加载完成前不呈现 img，
 *   且 jsdom 永不触发 load —— 组件测试无法断言 `src`，线上也无法在图片解码前
 *   保持既有首字底色；本组件按 ChannelLogo 的「首字打底 + img 覆盖淡入」状态机
 *   实现（零布局位移、加载失败即回到首字）；
 * - 容器用 shadcn `Avatar`/`AvatarFallback`（尺寸/圆角/语义 soft 色经
 *   AVATAR_COLOR_CLASS 取迁移前 soft 档基线），只有图片图层是原生 img；
 *   交互与可访问性由宿主承担（每个展示点都有相邻姓名文本）。
 *
 * 装饰性约定：本组件 `aria-hidden`（不提供可读名），可读名称由相邻文本
 * （身份菜单姓名、档案行名称、选档按钮文本）承担，避免重复朗读。
 */
import { useState, type ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { AVATAR_COLOR_CLASS, isPresetAvatar, presetOfAvatar, type AvatarColor } from './avatar-presets';

export type ProfileAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<ProfileAvatarSize, string> = {
  xs: 'size-6',
  sm: 'size-8',
  md: 'size-10',
  lg: 'size-20',
  xl: 'size-24',
};

const ICON_CLASS: Record<ProfileAvatarSize, string> = {
  xs: 'size-3.5',
  sm: 'size-4',
  md: 'size-5',
  lg: 'size-10',
  xl: 'size-12',
};

const INITIAL_CLASS: Record<ProfileAvatarSize, string> = {
  xs: 'text-xs',
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

/** 档案角色 → 回退语义色（主管理员 accent / 儿童 warning / 其他 default） */
export function profileAvatarColor(profile: {
  readonly isMain: boolean;
  readonly type: 'adult' | 'child';
}): AvatarColor {
  if (profile.isMain) {
    return 'accent';
  }
  return profile.type === 'child' ? 'warning' : 'default';
}

export interface ProfileAvatarProps {
  /** 头像值（`profile.avatar`）；null/缺省 = 首字回退 */
  readonly avatar: string | null | undefined;
  /** 档案名称：首字回退与 alt 文案来源 */
  readonly name: string;
  /**
   * 回退语义色；缺省按「非主档案 / 非儿童」的 default 档。
   * 传 null 时预置仍用预置自身颜色，图片与首字态用 default。
   */
  readonly color?: AvatarColor;
  readonly size?: ProfileAvatarSize;
  readonly className?: string;
}

interface ImagePhase {
  /** 相位所属 src：src 变化即整体重置，旧图不残留 */
  readonly src: string;
  readonly phase: 'loading' | 'loaded' | 'error';
}

export function ProfileAvatar({
  avatar,
  name,
  color = 'default',
  size = 'md',
  className,
}: ProfileAvatarProps): ReactNode {
  const preset = presetOfAvatar(avatar);
  // 预置优先自身语义色（预置的价值就是「图标 + 配色」成套），否则用宿主给出的角色色
  const fallbackColor = preset?.color ?? color;
  const initial = name.trim().slice(0, 1) || 'P';
  const [phase, setPhase] = useState<ImagePhase | null>(null);

  const imageSrc =
    preset === null && !isPresetAvatar(avatar) && avatar !== null && avatar !== undefined && avatar !== ''
      ? avatar
      : null;
  // src 变化时渲染期派生重置（React 官方 props→state 调整模式，与 ChannelLogo 同款）
  if (phase !== null && phase.src !== imageSrc) {
    setPhase(imageSrc === null ? null : { src: imageSrc, phase: 'loading' });
  }
  const currentPhase: ImagePhase | null =
    imageSrc === null ? null : phase?.src === imageSrc ? phase : { src: imageSrc, phase: 'loading' };
  const loaded = currentPhase?.phase === 'loaded';
  const failed = currentPhase?.phase === 'error';

  return (
    <Avatar
      aria-hidden="true"
      className={`${SIZE_CLASS[size]} shrink-0 overflow-hidden rounded-full ring-1 ring-inset ring-border after:hidden ${className ?? ''}`}
      data-testid="profile-avatar"
      data-avatar-kind={preset !== null ? 'preset' : imageSrc !== null ? 'image' : 'initial'}
    >
      {/* 首字/图标打底层：图片加载完成后淡出（DOM 序在 img 之前 = 绘制序在下）；
          soft 语义色经 AVATAR_COLOR_CLASS 取迁移前 Avatar.Fallback color 档基线 */}
      <AvatarFallback
        className={`${AVATAR_COLOR_CLASS[fallbackColor].bg} ${AVATAR_COLOR_CLASS[fallbackColor].text} ${INITIAL_CLASS[size]} font-semibold transition-opacity duration-200 ${
          loaded ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {preset !== null ? <preset.Icon className={ICON_CLASS[size]} aria-hidden="true" /> : initial}
      </AvatarFallback>
      {imageSrc !== null && !failed ? (
        <img
          src={imageSrc}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          data-testid="profile-avatar-image"
          className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={() => {
            setPhase({ src: imageSrc, phase: 'loaded' });
          }}
          onError={() => {
            setPhase({ src: imageSrc, phase: 'error' });
          }}
          ref={(img) => {
            // 缓存即时完成兜底：命中 HTTP 缓存时 load 事件可能早于处理挂载
            if (img !== null && img.complete && img.naturalWidth > 0 && currentPhase?.phase === 'loading') {
              setPhase({ src: imageSrc, phase: 'loaded' });
            }
          }}
        />
      ) : null}
    </Avatar>
  );
}