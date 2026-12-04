/**
 * 预置头像登记表（022-user-avatar, spec FR-001）。
 *
 * - 预置头的「服务端表示」是稳定字符串 `preset:<key>`；本文件是 key → 视觉
 *   （Lucide 线性图标 + HeroUI 语义 soft 色）的唯一映射表，服务端只校验形态
 *   （见 server `profile/domain/avatar-value.ts` 的 AVATAR_PRESET_KEYS，两表键集必须一致）；
 * - 颜色取 HeroUI 语义色档（accent/success/warning/danger/default），不写裸色值
 *   （宪章技术约束 8）；图标来自已安装的 lucide-react（约束 9），不引入图标包。
 *
 * 新增预置 = 同时改本表与 server 键表（契约测试钉住非法 key → 400）。
 */
import {
  Bird,
  Cat,
  Dog,
  Fish,
  Gamepad2,
  Rabbit,
  Rocket,
  Star,
  type LucideIcon,
} from 'lucide-react';

/** HeroUI Avatar.Fallback 支持的语义色档 */
export type AvatarColor = 'accent' | 'success' | 'warning' | 'danger' | 'default';

export interface AvatarPreset {
  readonly key: string;
  /** 中文可读名（选择控件 aria-label 与提示文案使用） */
  readonly label: string;
  readonly Icon: LucideIcon;
  readonly color: AvatarColor;
}

/**
 * 语义色 → 静态工具类（Tailwind 需可静态分析，禁止 `text-${color}` 拼接）。
 * 供选择网格把每个预置渲染成「对应颜色的小圆钮」。
 */
export const AVATAR_COLOR_CLASS: Record<AvatarColor, { bg: string; text: string; hover: string }> = {
  accent: {
    bg: 'bg-accent-soft',
    text: 'text-accent-soft-foreground',
    hover: 'hover:bg-accent-soft-hover',
  },
  success: {
    bg: 'bg-success-soft',
    text: 'text-success-soft-foreground',
    hover: 'hover:bg-success-soft-hover',
  },
  warning: {
    bg: 'bg-warning-soft',
    text: 'text-warning-soft-foreground',
    hover: 'hover:bg-warning-soft-hover',
  },
  danger: {
    bg: 'bg-danger-soft',
    text: 'text-danger-soft-foreground',
    hover: 'hover:bg-danger-soft-hover',
  },
  default: {
    bg: 'bg-default-soft',
    text: 'text-default-soft-foreground',
    hover: 'hover:bg-default-soft-hover',
  },
};

/** 预置目录（顺序即选择网格顺序） */
export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { key: 'cat', label: '猫咪', Icon: Cat, color: 'warning' },
  { key: 'dog', label: '小狗', Icon: Dog, color: 'accent' },
  { key: 'rabbit', label: '兔子', Icon: Rabbit, color: 'danger' },
  { key: 'bird', label: '小鸟', Icon: Bird, color: 'success' },
  { key: 'fish', label: '小鱼', Icon: Fish, color: 'default' },
  { key: 'gamepad', label: '游戏手柄', Icon: Gamepad2, color: 'success' },
  { key: 'rocket', label: '火箭', Icon: Rocket, color: 'danger' },
  { key: 'star', label: '星星', Icon: Star, color: 'accent' },
];

const PRESET_PREFIX = 'preset:';
const PRESET_BY_KEY = new Map(AVATAR_PRESETS.map((preset) => [preset.key, preset]));

/** 头像值是否声明为预置（含未知 key —— 未知 key 应回退首字而非当作图片 URL） */
export function isPresetAvatar(avatar: string | null | undefined): boolean {
  return avatar !== null && avatar !== undefined && avatar.startsWith(PRESET_PREFIX);
}

/** 头像值 → 预置项；非预置（图片/空/缺省/未知 key）返回 null */
export function presetOfAvatar(avatar: string | null | undefined): AvatarPreset | null {
  if (avatar === null || avatar === undefined || !isPresetAvatar(avatar)) {
    return null;
  }
  return PRESET_BY_KEY.get(avatar.slice(PRESET_PREFIX.length)) ?? null;
}

/** 预置 key → 存储值 */
export function avatarValueOfPreset(key: string): string {
  return `${PRESET_PREFIX}${key}`;
}

/**
 * 本地上传头像 URL 前缀（与 server AVATAR_UPLOAD_URL_PREFIX 一致）。
 * 仅用于预览/判断「是否自定义图片」，不解析文件名。
 */
export const AVATAR_UPLOAD_URL_PREFIX = '/api/public/media/custom-avatars/';

/** 是否为自定义上传图片（区别于预置与外部 URL） */
export function isUploadedAvatar(avatar: string | null): boolean {
  return avatar !== null && avatar.startsWith(AVATAR_UPLOAD_URL_PREFIX);
}