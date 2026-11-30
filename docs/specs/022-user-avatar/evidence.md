# Evidence: 022-user-avatar

日期：2026-11-30。规格 [spec.md](spec.md)（Accepted）与 [plan.md](plan.md) 的实施记录。

## 变更面

### 服务端（`apps/server`）

| 层 | 文件 | 内容 |
| --- | --- | --- |
| domain | `contexts/profile/domain/avatar-value.ts` | `AVATAR_PRESET_KEYS`（8 键）、`AVATAR_UPLOAD_EXTENSIONS`（png/jpg/jpeg/webp/gif，**不含 svg**）、`AVATAR_VALUE_MAX_LENGTH=1024`、`AVATAR_UPLOAD_MAX_BYTES=5MiB`、`isValidAvatarValue` / `normalizeUploadExtension` / `isUploadAvatarFilename` / `uploadAvatarContentType` |
| port | `contexts/profile/application/profile-store.port.ts` | `UpdateAvatarInput` + `updateProfileAvatarCas`（接口扩展，无实现细节泄漏） |
| infrastructure | `contexts/profile/infrastructure/profile-store.drizzle.ts` | 单语句 CAS：`UPDATE ... WHERE id AND household_id AND account_id AND version RETURNING`，`version + 1` |
| application | `contexts/profile/application/profile-avatar.service.ts` | `setOwnAvatar`（403 未选档 / 400 非法值 / 409 版本冲突）、`uploadOwnAvatar`（data URL 与裸 base64、MIME 前缀、空/超限、UUID 落盘） |
| interface | `contexts/profile/interface/profile-avatar.controller.ts` | `PATCH /profile/avatar`、`POST /profile/avatar/upload`；守卫链 `SessionGuard → CurrentProfileGuard → SameOriginGuard`；strict schema |
| interface | `contexts/profile/interface/public-avatar.controller.ts` | `GET /public/media/custom-avatars/:filename`；`RateLimitGuard` + `@RateLimit('public')`；`path.basename` 兜底；`Cache-Control: public, max-age=86400` |
| 装配 | `contexts/profile/profile.module.ts` | 注册 3 个控制器 + `HttpCommonModule` |
| 发布面 | `contexts/profile/index.ts` | 导出 `isValidAvatarValue` / `isUploadAvatarFilename` / `uploadAvatarContentType` / `AVATAR_*` |
| 既有端点扩展 | `contexts/settings/application/settings-profiles.service.ts`、`interface/settings-profiles.controller.ts` | 建/编的 `avatar` 支持 `null` 与四态校验（`z.string().max(1024)` / `.nullable().optional()`） |

### Web（`apps/web`）

| 文件 | 内容 |
| --- | --- |
| `features/profiles/avatar-presets.tsx` | 预置登记表（key → Lucide 图标 + 语义 soft 色）、`AVATAR_COLOR_CLASS`（静态类名，避免拼接）、`presetOfAvatar` / `isPresetAvatar` / `avatarValueOfPreset` / `isUploadedAvatar` |
| `features/profiles/profile-avatar.tsx` | 三态渲染：预置图标 / 图片（首字打底 + `onLoad` 淡入）/ 首字回退；`onError` 卸载 img；`aria-hidden` 装饰性 |
| `features/profiles/avatar-picker.tsx` | `ToggleButtonGroup` 单选预置（8 个中文可读名 + 选中环）、隐藏 `<input type="file">` + HeroUI Button、`FileReader` 上传、5MiB/`image/` 本地预检、`role="alert"` 错误、`isSaving` 全禁用 |
| `features/profiles/avatar-api.ts` | `patchOwnAvatar` / `uploadAvatar`（均走 `privateFetch`） |
| `features/settings/settings-profile-page.tsx` | 「我的档案」头像自助：选/传/清即 PATCH（CAS），回包版本接管后续 CAS，成功后 `session.refresh()` + 失效 `settings.profiles` |
| `features/settings/settings-profiles-page.tsx` | 列表行头像；新建/编辑表单（master 起为 Modal 弹层）内接入 `AvatarPicker`；`avatar` 仅变更时进请求体（含 `null` 清除）；`dirty` 纳入 avatar |
| `features/settings/shared/settings-api.ts` | `ProfileSummary.avatar: string \| null`；`patchProfile` 的 `avatar?: string \| null` |
| `features/profiles/identity-menu.tsx` | 顶栏头像改由 `ProfileAvatar` 渲染 |
| `features/profiles/profile-picker-step.tsx` | 选档列表行左侧头像 |
| `layouts/SettingsLayout.tsx` | 侧栏档案名行前缀头像 |

## 自动化证据

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| 服务端 typecheck | `pnpm --filter @hmp/server typecheck` | PASS |
| Web typecheck | `pnpm --filter @hmp/web typecheck` | PASS |
| Lint | `pnpm lint` | PASS |
| 依赖边界 | `pnpm --filter @hmp/server audit:boundaries` | PASS（313 模块 / 1638 依赖，零违规） |
| 分层纯度 | `pnpm --filter @hmp/server audit:purity` | PASS（application/domain 无 database 值导入） |
| 服务端头像契约 | `pnpm --filter @hmp/server test` → `test/contract/profile-avatar.e2e-spec.ts` | **PASS（7/7）** |
| Web 头像组件 | `vitest run test/features/profiles/{profile-avatar,avatar-picker,identity-menu}.spec.tsx` | **PASS（18/18）** |
| Web「我的档案」自助 | `vitest run test/settings/settings-profile-avatar.spec.tsx` | **PASS（6/6）** |
| Web 成员管理头像 | `vitest run test/settings/settings-profiles-avatar.spec.tsx` | **PASS（4/4）** |
| Web 全量 | `pnpm --filter @hmp/web test` | 631 passed / 1 skipped / **1 failed（既有，见下）** |
| 服务端全量 | `pnpm --filter @hmp/server test` | 2468 passed / **38 failed（既有，见下）** |

### 契约测试覆盖（`profile-avatar.e2e-spec.ts`，7 例）

1. 预置设置 + CAS：首次 200、版本 +1；用旧版本重放 → 409。
2. 上传 + 匿名读取：`POST /profile/avatar/upload` → 200 `{url,filename}`；`GET /api/public/media/custom-avatars/<file>` 200 + `Content-Type` + `Cache-Control: public, max-age=86400`。
3. 管理端：`POST /settings/profiles` 带 `avatar` 201；`PATCH` 带 `avatar: null` 清除。
4. 负向身份：401（无会话）/ 403（未选档）/ 403 `FORBIDDEN`（跨站 Origin），且行值与版本零变更。
5. 负向请求体：非法 avatar 形态（`data:` / `javascript:` / 相对路径 / 空串 / 超长）与夹带 `profileId` / `householdId` / `isAdmin` → 400 `VALIDATION_FAILED`，零写入。
6. CAS 冲突：过期 `expectedVersion` → 409 `VERSION_CONFLICT`，行值不变。
7. 上传负向与静态读取：超 5MiB / 空字节 / 非图片 MIME → 400（零落盘）；不存在文件、路径穿越、未知扩展名 → 404 同形。

## 关键行为证据

- **零迁移**：`profile.avatar` 是既有 nullable TEXT 列；值语义扩展不改变表结构。
- **CAS 原子性**：`updateProfileAvatarCas` 为单条 `UPDATE ... RETURNING`，条件含 `id + household_id + account_id + version`，`version = version + 1`；不命中即 409，不泄露行存在性。
- **身份只来自会话**：写路径无 `profileId` 入参；strict schema 拒绝身份字段（契约用例 5）。
- **上传不绑归属**：`POST /profile/avatar/upload` 只落盘并返回 URL，不写库；归属由随后的 PATCH 决定（管理员建/编场景则由该端点自行决定是否入表单）。
- **扩展名白名单不含 `.svg`**（与 018 台标口径有意不同）：静态读取与上传共用同一白名单，规避脚本面。
- **统一渲染**：`ProfileAvatar` 在顶栏、选档、设置侧栏、我的档案、成员列表、表单预览同一实现；图片加载失败回落首字（Web 用例断言 `onError` 后 img 卸载）。
- **顶栏即时同步**：PATCH 成功 → `session.refresh()`（`/auth/session` 无缓存硬请求）；Web 用例断言 `refresh` 被调用一次且 PATCH 体为 `{ avatar, expectedVersion }`。
- **连续改头像不误报 409**：以 PATCH 回包的 `{avatar, version}` 作为短期事实源，第二次 CAS 用新版本（Web 用例断言 `expectedVersion` 7 → 8）。
- **`disallowEmptySelection` 移除**：初版曾加该属性导致「点已选项无法反馈」，实测后改为受控 `selectedKeys` 显式表达（重复点击已选项为 no-op，符合单选语义）。

## 与 master 弹层化的整合

合入 master 时（`187080e feat(web): 成员管理全部操作统一 Modal 弹层化`）与本次改动落在同一文件，冲突按「保留 master 的 Modal 结构 + 在表单内插入头像选择器」解决：

- 新建/编辑表单仍挂在 `Modal.Root` → `Modal.Dialog` → `Modal.Body` 内，`aria-label` 与 `data-testid`（`create-profile-modal` / `edit-profile-modal`）保持 master 语义；
- `AvatarPicker` 插在「名称」与「类型/PIN」之间，与内联版位置一致；
- 提交按钮仍在 `Form` 内（Enter 提交语义不变）；
- master 的 `profiles-modals.spec.tsx`（5 例）与本次 4 例头像用例同时通过（19 例合计全绿）。

## 既有失败（非本规格）

两条失败均在 HEAD（`58ff22f`）上以独立 worktree 复现，本规格未触及对应代码路径：

- Web：`test/vod-switch.spec.tsx > C4 停后 resolve 失败`（停后 `renew` 计数断言 1 ≠ 0）——播放域 010。
- 服务端：38 例分布在 `favorites.service` / `progress-stop-resume` / `me-personal.contract` / `online-vod-*` / `privacy-negative` / `migration-0006` / `manual-binding` / `vod-public-catalog` / `log-redaction` 等——个人数据/目录/EPG/迁移域既有缺陷（`media_item.visible` 夹具与 018 未同步等历史原因，见 020 evidence 同款记录）。

验证方式：`git worktree add --detach <tmp> HEAD` 后在干净 HEAD 上运行同类用例，结果一致（`vod-switch` C4 失败；`favorites.service` + `migration-0006` 共 11 失败）。

## 待人工验收（未执行，不标记 Verified）

- [ ] 浏览器实测：普通成员从「我的档案」≤3 次操作完成换头像，顶栏即时变化（SC-001）。
- [ ] 浏览器实测：上传一张真实 PNG/WebP，刷新后头像保持（SC-002）。
- [ ] 浏览器实测：上传 6MB 图片与 `.txt` 文件，呈现可读错误且不上传。
- [ ] 移动端/窄屏：8 个预置按钮换行排布不溢出。
- [ ] 图片不可达（伪造上传路径）的破图回退观感确认。

## 已知取舍

- **孤立文件**：上传成功但用户取消保存会残留 `DATA_DIR/uploads/avatars/<uuid>.*`；与 018 台标同口径，无引用回收。文件名 UUID、目录限定、可人工清理。
- **无图片再编码**：不经服务端解码重编码，无法拦截「图片头 + 超长负载」类文件；但字节上限 5MiB、扩展名白名单、`Content-Type` 按扩展名固定、同源直读无 `nosniff` 之外的额外风险面（不解析内容、不做服务端图像处理）。
- **外部 URL 兼容**：既有 `http(s)://` 头像原样渲染，不做收紧；仅新增写入面受限。