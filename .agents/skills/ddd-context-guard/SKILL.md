---
name: ddd-context-guard
description: 当修改 apps/server 下的限界上下文、平台层、数据库事务或跨模块调用时使用，用于守住 DDD 依赖边界、端口反转与纯净度门禁。
---

# 服务端 DDD 边界守护

## 架构红线
1. **禁止 `platform → contexts` 反向依赖**：`apps/server/src/platform/**` 只能依赖抽象端口令牌（如 `platform.ports.ts`）；真实实现一律在 `apps/server/src/app.module.ts`（`PlatformPortsModule`）绑定。
2. **跨上下文禁止深导入内部实现**：上下文之间仅通过各上下文根导出面（`index.ts`）或平台端口交互。
3. **事务统一走 `UNIT_OF_WORK`**：新增需要参与跨上下文事务的仓储/参与者时，在 `AppModule` 的 `txStores` 注册工厂函数，不私建独立连接或全局可变 seam。
4. **禁止遗留未引用导出与死文件**。

## 改动后必跑门禁
```bash
pnpm --filter @hmp/server run audit:boundaries
pnpm --filter @hmp/server run audit:purity
pnpm --filter @hmp/server run audit:orphans
pnpm --filter @hmp/server run typecheck
pnpm --filter @hmp/server run test:unit
```
