# Implementation Plan: 用户与成员头像自定义

**Feature**: `022-user-avatar` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Status**: Implemented（待人工浏览器验收；见 [evidence.md](evidence.md)）

## Summary

复用 014/018 已确立的「base64 → `DATA_DIR/uploads/<subdir>` → 同源静态直读」资产模式，为 `profile.avatar` 增加受控写入面：自助 `PATCH /api/profile/avatar`（CAS）+ `POST /api/profile/avatar/upload`（本地上传）；公开只读 `GET /api/public/media/custom-avatars/:filename`。Web 端新增共享 `ProfileAvatar` 渲染组件与 `AvatarPicker`（预置网格 + 上传），接入「我的档案」（本人即时保存）、成员管理（管理员建/编）与五个展示点。零数据库迁移。

## Technical Context

- TypeScript ^5.8 / Node >=24 / pnpm 11；NestJS ^12、Drizzle ^0.44、better-sqlite3 ^13、Zod ^4；React 19、HeroUI 3.2.6、TanStack Query ^5、lucide-react 1.70.0。
- 服务端落位：`contexts/profile`（应用服务 + 控制器）；公开读取落 `contexts/media-catalog/interface/public-logo.controller.ts`（既有 custom-logos 同款，避免新模块注册成本）。
- 数据访问：扩展 `ProfileStore`/`ProfileTxStore` 端口（ADR-0015 D1），Drizzle 实现新增 `updateProfileAvatarCas`（单条 `UPDATE ... WHERE id AND household AND account AND version RETURNING` 语义）；`application` 不 value-import `@platform/database`（audit:purity 约束）。
- 上传落盘：`DATA_DIR/uploads/avatars`（`fs.mkdirSync(recursive)`），文件名 `randomUUID() + 白名单扩展名`；沿用既有 10MB body-parser 上限，业务层再限 5MB 解码后字节数。
- 校验：`strictObject` + `StrictBodyPipe`；`avatar` 形态校验为纯函数（可单测），四种合法形态见 spec FR-007。
- 测试：Vitest 3（server 契约 e2e + web jsdom）、Supertest、Testing Library。

## Constitution Check

| Gate | 结论 | 依据 |
| --- | --- | --- |
| 规格先于实现 | PASS | 本规格/计划先于编码提交 |
| Household/Profile 边界 | PASS | 写路径按会话语义定位行；无客户端身份字段；跨家庭 404/403 同形 |
| 公开浏览/受控播放分离 | PASS | 头像读取为公共只读、无身份依赖、无个人数据外泄（仅图片字节） |
| 破坏性变更/迁移 | PASS | 零迁移 |
| DDD 分层 | PASS | interface → application → port；infrastructure 仅 Drizzle/fs 适配 |
| HeroUI v3 + token | PASS | 偏差（原生 file input）已记录于 spec |
| lucide 图标 | PASS | 预置图标集中登记 |

## Phases

1. **Phase 1 契约与端口**：`avatar-value` 纯函数（校验 + 预置键）；`ProfileStore.updateProfileAvatarCas` 端口与实现；`PATCH /api/profile/avatar`、`POST /api/profile/avatar/upload`、`GET /api/public/media/custom-avatars/:filename`。
2. **Phase 2 管理端**：`settings-profiles` 的 `avatar` 支持 `null` + 形态校验。
3. **Phase 3 Web 共享件**：`avatar-presets.tsx`（预置换算）、`ProfileAvatar`（三态渲染）、`AvatarPicker`（预置网格 + 上传 + 预览 + 错误）。
4. **Phase 4 接线**：「我的档案」即时保存（选预置/上传即 PATCH）；成员管理建/编表单；五个展示点。
5. **Phase 5 证据**：契约负向测试、Web 组件测试、typecheck/lint/audit。

## Risks

- **孤立文件**：上传成功但未保存会残留文件；与 018 自定义台标同口径接受（无引用回收）。缓解：文件名 UUID、目录限定、可人工清理。
- **会话缓存一致性**：`/auth/session` 为前端身份事实来源，PATCH 成功必须 `refresh()`，否则顶栏滞后。以 `session.refresh()` + 失效 `settings.profiles` 双写解决。
- **`avatar` 既有外部 URL**：必须保持可渲染（FR-007 允许 http(s)），不做破坏式收紧。
- **SVG 风险**：本规格不把 `.svg` 纳入头像上传白名单（可含脚本），与台标口径有意不同；需在契约测试钉住。