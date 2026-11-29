/**
 * 头像数据访问（022-user-avatar, docs/specs/022-user-avatar/contracts/api.md §1）。
 *
 * - `patchOwnAvatar`：本人设/清头像（`PATCH /profile/avatar`，CAS）；
 * - `uploadAvatar`：本地上传（`POST /profile/avatar/upload`），返回同源 URL，
 *   **不**自动写入 Profile —— 由调用方决定是否落到某个档案（本人即时保存 /
 *   管理端建编表单随保存提交）。
 *
 * 传输一律 `privateFetch`（同源 Cookie 档）；错误保持 `FetchApiError` 原样上抛，
 * 文案由 UI 经 `formatApiError` 映射。
 */
import { privateFetch } from '../../shared/fetch';

export interface OwnAvatarReply {
  avatar: string | null;
  version: number;
}

export interface UploadAvatarReply {
  url: string;
  filename: string;
}

/** PATCH /profile/avatar：仅写会话当前激活档案；版本不符 → 409 VERSION_CONFLICT */
export function patchOwnAvatar(input: { avatar: string | null; expectedVersion: number }): Promise<OwnAvatarReply> {
  return privateFetch<OwnAvatarReply>('/profile/avatar', { method: 'PATCH', body: input });
}

/** POST /profile/avatar/upload：data 为 data URL 或裸 base64，解码后 ≤5MiB */
export function uploadAvatar(input: { filename: string; data: string }): Promise<UploadAvatarReply> {
  return privateFetch<UploadAvatarReply>('/profile/avatar/upload', { method: 'POST', body: input });
}