/**
 * 头像值形态校验与预置键表（022-user-avatar, contracts/api.md §0）。
 *
 * `profile.avatar` 是既有可空 TEXT 列（001 起），本规格不迁移：值语义在此收紧为
 * 四种合法形态，供三条写入路径共用（自助 PATCH、上传后由客户端回写、管理端建/编）：
 *
 *   null                                    → 首字母回退
 *   preset:<key>                            → 预置（Web 端把 key 映射为 Lucide 图标 + 语义色）
 *   /api/public/media/custom-avatars/<file> → 本地上传（同源静态直读）
 *   http(s)://...                           → 既有管理端外部图片（保持兼容，不破坏旧数据）
 *
 * 拒绝面：data:/javascript:/file:/相对路径/空串/超长 → 400 VALIDATION_FAILED。
 * 纯函数无 IO、无框架依赖，application 层可安全持有（audit:purity 约束）。
 *
 * 安全边界说明：允许 http(s) 外部 URL 是既有数据的兼容要求（001 ../001-openapi
 * avatar 为自由字符串），并非新增信任面 —— 该值只进 `<img src>`，不参与任何
 * 服务端解析或代理读取。
 */

/** 预置头像键（Web 端 `avatar-presets.tsx` 的映射表键集必须与本表一致） */
export const AVATAR_PRESET_KEYS = [
  'cat',
  'dog',
  'rabbit',
  'bird',
  'fish',
  'gamepad',
  'rocket',
  'star',
] as const;

export type AvatarPresetKey = (typeof AVATAR_PRESET_KEYS)[number];

/** 本地上传头像的同源 URL 前缀（与 public-logo.controller 的 custom-avatars 路由一一对应） */
export const AVATAR_UPLOAD_URL_PREFIX = '/api/public/media/custom-avatars/';

/** 上传扩展名白名单（不含 svg：头像不提供脚本能力，与台标口径有意不同） */
export const AVATAR_UPLOAD_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'] as const;

/** 头像值最大长度（防止把 base64 大对象塞进 TEXT 列） */
export const AVATAR_VALUE_MAX_LENGTH = 1024;

/** 上传解码后字节上限 5 MiB（与 Web 端预检一致） */
export const AVATAR_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

const PRESET_KEYS: ReadonlySet<string> = new Set(AVATAR_PRESET_KEYS);

/** 上传文件名：UUID + 白名单扩展名（不含路径分隔符，天然抵御穿越） */
const UPLOAD_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*\.(?:png|jpe?g|webp|gif)$/;
const PRESET_PATTERN = /^preset:[a-z0-9-]{1,32}$/;

/** 头像值是否合法（写入路径的唯一判定点；读取路径不做二次裁决，保证旧值可渲染） */
export function isValidAvatarValue(value: string): boolean {
  if (value.length === 0 || value.length > AVATAR_VALUE_MAX_LENGTH) {
    return false;
  }
  if (value.startsWith('preset:')) {
    if (!PRESET_PATTERN.test(value)) {
      return false;
    }
    return PRESET_KEYS.has(value.slice('preset:'.length));
  }
  if (value.startsWith(AVATAR_UPLOAD_URL_PREFIX)) {
    const file = value.slice(AVATAR_UPLOAD_URL_PREFIX.length);
    return UPLOAD_FILE_PATTERN.test(file);
  }
  // 既有外部图片：仅 http(s) 绝对 URL；其余方案一律拒绝
  return /^https?:\/\/[^\s]+$/i.test(value);
}

/** 上传扩展名归一：白名单内小写保留，其余回落 .png（与 018 upload-logo 同口径） */
export function normalizeUploadExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex < 0) {
    return '.png';
  }
  const ext = filename.slice(dotIndex).toLowerCase();
  return (AVATAR_UPLOAD_EXTENSIONS as readonly string[]).includes(ext) ? ext : '.png';
}

/** 供静态读取端复用的文件名判定（拒绝穿越与未知扩展名 → 404 同形） */
export function isUploadAvatarFilename(filename: string): boolean {
  return UPLOAD_FILE_PATTERN.test(filename);
}

/** 扩展名 → Content-Type（与白名单一一对应；未知返回 null → 404） */
export function uploadAvatarContentType(filename: string): string | null {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex < 0) {
    return null;
  }
  switch (filename.slice(dotIndex).toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return null;
  }
}