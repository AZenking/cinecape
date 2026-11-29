import fs from 'node:fs';
import path from 'node:path';
import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ProblemCode } from '@hmp/shared';
import { DomainError } from '@platform/http-common/domain-error';
import { RateLimit } from '@platform/http-common/rate-limit/rate-limit.decorator';
import { RateLimitGuard } from '@platform/http-common/rate-limit/rate-limit.guard';
import { getConfig } from '@platform/config/env';
import {
  isUploadAvatarFilename,
  uploadAvatarContentType,
} from '@contexts/profile/domain/avatar-value';

/**
 * 022-user-avatar — 本地上传头像的公共静态直读（contracts/api.md §2）：
 *
 *   GET /public/media/custom-avatars/:filename
 *
 * 与 014/018 的 `GET /public/media/custom-logos/:filename` 同口径：
 * - 匿名可读、不读取任何身份、不按 cookie 过滤（头像 URL 会出现在公开会话 DTO 中，
 *   但仅图片字节，无个人数据/目录/凭证）；
 * - `@RateLimit('public')`（每 IP 120 次/分钟；429 + Retry-After）；
 * - 文件名先过白名单（UUID + 扩展名），再 `path.basename` 兜底，双重阻断穿越；
 * - 不存在/非法名/未知扩展名 → 404 同形（不泄露存储形态）；
 * - 成功显式覆盖全局 `no-store`：`Cache-Control: public, max-age=86400`
 *   （文件名含随机 UUID，内容不可变，长缓存安全）。
 */
@Controller('public')
@UseGuards(RateLimitGuard)
@RateLimit('public')
export class PublicAvatarController {
  @Get('media/custom-avatars/:filename')
  avatar(@Param('filename') filename: string, @Res() res: Response): void {
    const safeName = path.basename(filename);
    const contentType = uploadAvatarContentType(safeName);
    if (safeName !== filename || !isUploadAvatarFilename(safeName) || contentType === null) {
      throw new DomainError(404, ProblemCode.NOT_FOUND);
    }
    const filePath = path.resolve(getConfig().DATA_DIR, 'uploads', 'avatars', safeName);
    if (!fs.existsSync(filePath)) {
      throw new DomainError(404, ProblemCode.NOT_FOUND);
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  }
}