---
name: openapi-contract-sync
description: 当新增或修改 HTTP API、请求/响应字段、状态码或前后端共享类型时使用，确保 OpenAPI 契约、@hmp/shared 类型、服务端 DTO 与前端查询层保持一致。
---

# OpenAPI 契约同步流程

## 触发场景
- 新增、修改或废弃 `/api/*` 路由、查询参数、请求体或响应 DTO。
- 需要让 `apps/web` 与 `apps/server` 共享最新接口类型。

## 必须遵循的步骤

1. **先改契约**：定位对应的权威 `docs/specs/*/contracts/openapi.yaml`（构建硬依赖共 7 份，见 `packages/shared/package.json` 的 `gen:types`）。
2. **重新生成共享类型并构建**：
   ```bash
   pnpm gen:types && pnpm --filter @hmp/shared build
   ```
   - 注意 `packages/shared/src/*-schema.d.ts` 属于自动生成产物，禁止手改。
3. **同步服务端实现**：
   - 更新对应 `apps/server/src/contexts/<ctx>/` 下的 Controller、Zod 校验与响应映射。
4. **同步前端消费方**：
   - 更新 `apps/web/src/features/<feature>/` 下的 API 客户端与 TanStack Query hooks。
5. **验收门禁**：
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm --filter @hmp/server run test:contract
   ```
