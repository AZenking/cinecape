/**
 * 头像自助服务（022-user-avatar）—— 纯函数模块（对齐 profile 上下文惯例）：
 *
 * - `setOwnAvatar`：CAS 写入当前激活 Profile（归属三键由会话推导，请求体身份字段
 *   已被 strict schema 拒绝）；版本不符 → 409 VERSION_CONFLICT（不静默覆盖）；
 * - `uploadOwnAvatar`：base64/data URL → 解码 → 有界校验 → `DATA_DIR/uploads/avatars`
 *   落盘 → 返回同源 URL（与 014/018 自定义台标同口径，但不写库、不绑归属）。
 *
 * 分层：application 只依赖 node 内建 + 自身 domain + platform 错误契约/配置值；
 * 文件系统写属用例编排的一环（018 upload-logo 先例落在 interface，本规格改为
 * application 以便纯函数单测与复用，仍不触碰 @platform/database）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ProblemCode } from '@hmp/shared';
import { getConfig } from '@platform/config/env';
import { DomainError, createDomainError } from '@platform/http-common/domain-error';
import type { SessionContext } from '@platform/http-common/current-session.decorator';
import { profileStore } from '@contexts/profile/application/profile-store.port';
import {
  AVATAR_UPLOAD_MAX_BYTES,
  AVATAR_UPLOAD_URL_PREFIX,
  isValidAvatarValue,
  normalizeUploadExtension,
} from '@contexts/profile/domain/avatar-value';

export interface SetOwnAvatarInput {
  /** null = 清除；其余必须通过 isValidAvatarValue */
  avatar: string | null;
  expectedVersion: number;
}

export interface OwnAvatarReply {
  avatar: string | null;
  version: number;
}

export interface UploadOwnAvatarInput {
  filename: string;
  /** data URL（data:image/png;base64,...）或裸 base64 */
  data: string;
}

export interface UploadOwnAvatarReply {
  url: string;
  filename: string;
}

/**
 * 写入当前激活 Profile 的头像。
 *
 * 归属三键：householdId/accountId 取自服务端会话，profileId 取会话当前 activeProfile
 * （CurrentProfileGuard 已校验存在/可用/归属）；任何客户端身份声明都进不了这里。
 */
export function setOwnAvatar(context: SessionContext, input: SetOwnAvatarInput): OwnAvatarReply {
  const profileId = context.session.activeProfileId;
  if (profileId === null) {
    // 守卫链已拦未选档；此分支为装配错误的 fail-closed（不得静默写任意行）
    throw new DomainError(403, ProblemCode.ACTIVE_PROFILE_REQUIRED);
  }
  if (input.avatar !== null && !isValidAvatarValue(input.avatar)) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, '头像值格式不受支持');
  }
  const row = profileStore().updateProfileAvatarCas({
    profileId,
    householdId: context.session.householdId,
    accountId: context.session.accountId,
    avatar: input.avatar,
    expectedVersion: input.expectedVersion,
  });
  if (row === undefined) {
    // 行不存在/归属不符/版本过期一律同形 409：不泄露行存在性（归属读已在 CAS 内完成）
    throw createDomainError('VERSION_CONFLICT', '头像已被其他操作修改，请刷新后重试');
  }
  return { avatar: row.avatar, version: row.version };
}

/**
 * 本地上传：解码 → 上限 → 扩展名归一 → UUID 落盘 → 同源 URL。
 *
 * 校验次序（契约 §1）：空 data / 非图片 MIME / 解码为空 / >5MiB → 400；全部在任何
 * 落盘动作之前完成，失败路径零副作用。
 */
export function uploadOwnAvatar(input: UploadOwnAvatarInput): UploadOwnAvatarReply {
  const dataUrlMatch = /^data:([^;,]+);base64,/i.exec(input.data);
  if (dataUrlMatch !== null && !(dataUrlMatch[1] as string).toLowerCase().startsWith('image/')) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, '仅支持图片文件');
  }
  const rawData = input.data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/i, '');
  const buffer = Buffer.from(rawData, 'base64');
  if (buffer.byteLength === 0) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, '图片内容为空');
  }
  if (buffer.byteLength > AVATAR_UPLOAD_MAX_BYTES) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, '头像图片大小不能超过 5MB');
  }
  const filename = `${randomUUID()}${normalizeUploadExtension(input.filename)}`;
  const uploadDir = path.resolve(getConfig().DATA_DIR, 'uploads', 'avatars');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.writeFileSync(path.join(uploadDir, filename), buffer);
  return {
    url: `${AVATAR_UPLOAD_URL_PREFIX}${filename}`,
    filename,
  };
}

/** 供契约测试/诊断使用：头像上传目录（不对外暴露） */
export function avatarUploadDir(): string {
  return path.resolve(getConfig().DATA_DIR, 'uploads', 'avatars');
}