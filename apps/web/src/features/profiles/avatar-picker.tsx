/**
 * AvatarPicker —— 头像选择器（022-user-avatar, spec FR-001/FR-002/FR-010）。
 *
 * 受控组件：只负责「产出一个合法的 avatar 值」，持久化交给调用方
 * （我的档案 = 选择即 PATCH；成员管理 = 随表单保存）：
 * - 预置：ToggleGroup 单选（8 个语义色 + Lucide 图标按钮，带中文可读名，
 *   选中态由 `data-selected` 着色 + 可见勾选环共同表达，不只靠颜色）；
 * - 上传：隐藏原生 `<input type="file">` + shadcn Button 触发（约束 5 偏差记录，
 *   与 018 `ChannelEditModal` 既有模式一致：组件库无文件选择组件，
 *   原生控件仅作浏览器能力载体，可见交互全部由组件层承载）；
 * - 上传前本地预检（image/* + ≤5MiB），上传成功后把同源 URL 交给调用方；
 * - 清除：把 null 交给调用方（回落姓名首字）；
 * - 所有失败经 `role="alert"` 文本呈现（不只用颜色/图标）。
 */
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Trash2, Upload } from 'lucide-react';
import {
  AVATAR_COLOR_CLASS,
  AVATAR_PRESETS,
  avatarValueOfPreset,
  presetOfAvatar,
  type AvatarColor,
} from './avatar-presets';
import { ProfileAvatar } from './profile-avatar';
import { uploadAvatar } from './avatar-api';

/** 与 server AVATAR_UPLOAD_MAX_BYTES 一致：解码后 ≤5 MiB */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_MIME = 'image/png,image/jpeg,image/webp,image/gif';

/** 预置钮状态色:抵消 toggleVariants 的 selected 弱面与 hover 弱字,
 *  保持视觉基线「选中/悬停仍用预置自身语义色」(静态类供 Tailwind 分析) */
const PRESET_STATE_CLASS: Record<AvatarColor, string> = {
  accent: 'data-selected:bg-accent-soft hover:text-accent-soft-foreground',
  success: 'data-selected:bg-success-soft hover:text-success-soft-foreground',
  warning: 'data-selected:bg-warning-soft hover:text-warning-soft-foreground',
  danger: 'data-selected:bg-danger-soft hover:text-danger-soft-foreground',
  default: 'data-selected:bg-default-soft hover:text-default-soft-foreground',
};

export interface AvatarPickerIdentity {
  readonly name: string;
  readonly badge?: ReactNode;
  readonly subtitle?: string;
}

export interface AvatarPickerProps {
  /** 当前头像值（受控；调用方以服务端真值回填） */
  readonly value: string | null | undefined;
  /** 档案名：预览首字回退 */
  readonly name: string;
  /** 回退语义色（我的档案传角色色；管理端可省略） */
  readonly color?: AvatarColor;
  /**
   * 产出新头像值：预置选中 / 上传成功 / 清除（null）。
   * 调用方负责持久化；失败时保持 `value` 不变即可自然回退显示。
   */
  readonly onChange: (avatar: string | null) => void;
  /** 持久化在途：禁用一切交互（防重复提交与中途换图） */
  readonly isSaving?: boolean;
  readonly disabled?: boolean;
  /** 测试注入：替换默认上传实现 */
  readonly uploadFile?: (file: File) => Promise<string>;
  /**
   * 可选名片头部：传入时呈「个人名片 + 换头像」一体化布局（/settings/profile）；
   * 未传时保留紧凑表单模式（管理端 Modal）。
   */
  readonly identity?: AvatarPickerIdentity;
}

async function defaultUpload(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
  const reply = await uploadAvatar({ filename: file.name, data: dataUrl });
  return reply.url;
}

export function AvatarPicker({
  value,
  name,
  color = 'default',
  onChange,
  isSaving = false,
  disabled = false,
  uploadFile = defaultUpload,
  identity,
}: AvatarPickerProps): ReactNode {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentPreset = presetOfAvatar(value);
  const busy = isSaving || uploading;
  const locked = disabled || busy;

  const handleFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    // 允许再次选择同一文件：先清空 input 值
    event.target.value = '';
    if (file === undefined) {
      return;
    }
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('请选择图片文件（PNG / JPG / WebP / GIF）');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('图片大小不能超过 5MB');
      return;
    }
    setUploading(true);
    try {
      const url = await uploadFile(file);
      onChange(url);
    } catch {
      setError('头像上传失败，请重试');
    } finally {
      setUploading(false);
    }
  };

  /** 上传/清除操作按钮（两种模式复用同一套） */
  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_MIME}
        className="hidden"
        data-testid="avatar-file-input"
        onChange={(event) => void handleFile(event)}
      />
      <Button
        variant="secondary"
        size="sm"
        className="gap-1.5 [&>svg]:-mx-0.5"
        isDisabled={locked}
        isPending={uploading}
        onPress={() => inputRef.current?.click()}
        data-testid="avatar-upload"
      >
        {uploading ? <Spinner className="size-4 text-accent" /> : <Upload className="size-3.5" aria-hidden="true" />}
        上传本地图片
      </Button>
      {value !== null && value !== undefined ? (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted [&>svg]:-mx-0.5"
          isDisabled={locked}
          onPress={() => {
            setError(null);
            onChange(null);
          }}
          data-testid="avatar-clear"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          清除头像
        </Button>
      ) : null}
    </div>
  );

  /** 预置选择网格（两种模式复用同一套） */
  const presetGrid = (
    <ToggleGroup
      selectionMode="single"
      isDisabled={locked}
      aria-label="预置头像"
      className="flex flex-wrap justify-center gap-2"
      selectedKeys={currentPreset === null ? new Set<string>() : new Set([currentPreset.key])}
      onSelectionChange={(keys) => {
        const key = [...keys][0];
        if (typeof key !== 'string' || key === currentPreset?.key) {
          return;
        }
        setError(null);
        onChange(avatarValueOfPreset(key));
      }}
    >
      {AVATAR_PRESETS.map((preset) => {
        const Icon = preset.Icon;
        const tone = AVATAR_COLOR_CLASS[preset.color];
        return (
          <ToggleGroupItem
            key={preset.key}
            id={preset.key}
            aria-label={`${preset.label}头像`}
            className={`size-11 shrink-0 rounded-full p-0 ${tone.bg} ${tone.text} ${tone.hover} ${PRESET_STATE_CLASS[preset.color]} data-[selected=true]:ring-2 data-[selected=true]:ring-accent data-[selected=true]:ring-offset-2 data-[selected=true]:ring-offset-surface [&>svg]:!size-5`}
          >
            <Icon className="size-5" aria-hidden="true" />
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );

  // 名片模式（/settings/profile 使用）
  if (identity !== undefined) {
    return (
      <div className="flex flex-col gap-4" data-testid="avatar-picker">
        {/* 名片头部：左大头像 + 右信息与操作 */}
        <div className="flex flex-wrap items-center gap-5">
          <ProfileAvatar avatar={value} name={name} color={color} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="truncate text-lg font-semibold text-foreground">{identity.name}</span>
              {identity.badge !== undefined ? identity.badge : null}
            </div>
            {identity.subtitle !== undefined ? (
              <p className="text-sm text-muted">{identity.subtitle}</p>
            ) : null}
            {actionButtons}
          </div>
        </div>

        {/* 预置头像区 */}
        <div className="rounded-xl bg-surface-secondary/60 p-3.5">
          <span className="mb-3 block text-xs font-medium text-muted">预置头像</span>
          {presetGrid}
        </div>

        {error !== null ? (
          <p role="alert" className="text-sm text-danger" data-testid="avatar-picker-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  // 紧凑模式（管理端 Modal / 单测默认路径）
  return (
    <div className="flex flex-col gap-3" data-testid="avatar-picker">
      <div className="flex items-center gap-4">
        <ProfileAvatar avatar={value} name={name} color={color} size="xl" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium text-foreground">头像</span>
          <span className="text-xs text-muted">选择下方预置，或上传本地图片；不选则显示姓名首字。</span>
          <div className="pt-1">{actionButtons}</div>
        </div>
      </div>

      {presetGrid}

      {error !== null ? (
        <p role="alert" className="text-sm text-danger" data-testid="avatar-picker-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}