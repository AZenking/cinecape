import { Body, Controller, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentProfile, type ProfileContext } from '@platform/http-common/profile-context/current-profile.decorator';
import { CurrentProfileGuard } from '@platform/http-common/profile-context/current-profile.guard';
import { CurrentSession, type SessionContext } from '@platform/http-common/current-session.decorator';
import { SameOriginGuard } from '@platform/http-common/same-origin/same-origin.guard';
import { SessionGuard } from '@platform/http-common/session.guard';
import { StrictBodyPipe } from '@platform/http-common/strict-input/strict-pipes';
import { strictObject } from '@platform/http-common/strict-input/strict-schema';
import {
  setOwnAvatar,
  uploadOwnAvatar,
  type OwnAvatarReply,
  type UploadOwnAvatarReply,
} from '@contexts/profile/application/profile-avatar.service';
import { AVATAR_VALUE_MAX_LENGTH } from '@contexts/profile/domain/avatar-value';

/**
 * 头像自助路由（022-user-avatar, contracts/api.md §1）：
 *
 *   PATCH /api/profile/avatar          → 200 { avatar, version }（CAS）
 *   POST  /api/profile/avatar/upload   → 200 { url, filename }
 *
 * 授权次序与 /profile/preferences 完全一致（ADR-0017 免套娃）：
 * SessionGuard（401）→ CurrentProfileGuard（未选档/停用/归属不符 403
 * ACTIVE_PROFILE_REQUIRED）→ 严格入参（400）→ 应用服务（CAS 409）。
 * 写路由叠 SameOriginGuard（跨站 403 / 非 JSON 体 400）。
 *
 * 身份键只从服务端会话推导：请求体不接受 profileId/householdId/isAdmin，
 * strictObject 对未知字段一律 400（不泄露校验细节、不可借字段扩大权限）。
 * 头像属「个人档案的展示属性」，与偏好同为零 PIN/密码阻断；儿童档案同样可自助。
 */

/** avatar 允许 null（清除）或受控字符串；具体形态由 domain 纯函数裁决（400 同码） */
const setAvatarSchema = strictObject({
  avatar: z.string().max(AVATAR_VALUE_MAX_LENGTH).nullable(),
  expectedVersion: z.number().int().min(1),
});

/** 上传：filename 只用于取扩展名，data 为 data URL 或裸 base64（解码后 5MiB 上限） */
const uploadAvatarSchema = strictObject({
  filename: z.string().min(1).max(255),
  data: z.string().min(1).max(8 * 1024 * 1024),
});

@Controller('profile')
@UseGuards(SessionGuard, CurrentProfileGuard)
export class ProfileAvatarController {
  /** PATCH /profile/avatar：仅写会话当前激活 Profile；版本不符 409 */
  @Patch('avatar')
  @UseGuards(SameOriginGuard)
  setAvatar(
    @Body(new StrictBodyPipe(setAvatarSchema)) body: z.infer<typeof setAvatarSchema>,
    @CurrentSession() context: SessionContext,
    // CurrentProfileGuard 已校验；显式取用为让边界装配错误在此 fail-closed
    @CurrentProfile() _profile: ProfileContext,
  ): OwnAvatarReply {
    return setOwnAvatar(context, body);
  }

  /** POST /profile/avatar/upload：本地上传，返回同源 URL（不自动写入 Profile） */
  @Post('avatar/upload')
  @HttpCode(200)
  @UseGuards(SameOriginGuard)
  upload(
    @Body(new StrictBodyPipe(uploadAvatarSchema)) body: z.infer<typeof uploadAvatarSchema>,
    @CurrentProfile() _profile: ProfileContext,
  ): UploadOwnAvatarReply {
    return uploadOwnAvatar(body);
  }
}