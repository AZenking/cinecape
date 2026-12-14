# Cinecape (映岬) — Agent 工程手册

面向家庭 NAS 的自托管媒体平台（单 Household + 多 Profile），统一管理 IPTV 直播、EPG 节目单、本地/在线点播与受控播放。

## 目录结构（Node.js 24 + pnpm 11 Monorepo）

- `apps/server` (`@hmp/server`)：NestJS 12 + SQLite (`better-sqlite3` + Drizzle ORM) + Zod 4 + Argon2 + FFmpeg/ffprobe 子进程。
  - `src/platform/`：基础设施（DB、迁移、HTTP 公共拦截器/过滤器、SafeUpstream、UnitOfWork、端口令牌）。
  - `src/contexts/`：11 个 DDD 限界上下文（`identity-access`、`profile`、`policy`、`sources`、`live-tv`、`epg`、`media-catalog`、`online-vod`、`playback`、`personal-data`、`settings`）。
- `apps/web` (`@hmp/web`)：React 19 + Vite 7 + React Router 7 + Tailwind CSS v4 + HeroUI v3 (`@heroui/react@3.2.6`) + TanStack Query v5 + Video.js / hls.js。
  - `src/app/`：路由注册（`routes.tsx`）、Provider 与全局意图协调器。
  - `src/features/`：11 个业务域模块（`home`、`live`、`epg`、`catalog`、`playback`、`favorites`、`history`、`profiles`、`auth`、`settings`、`shared-programme`）。
- `packages/shared` (`@hmp/shared`)：基于 OpenAPI 契约生成的共享类型包。
- `docs/`：`constitution.md`（项目宪章）、`homeMediaDomainModel.md`（领域模型）、`roadmap.md`、`adr/`、`specs/`。
- `DESIGN.md`：视觉与设计系统规范。

## 常用命令

```bash
pnpm dev                     # 并行启动 server (:3000, /api) + web (:5173)
pnpm gen:types               # 从 7 份 OpenAPI 契约重新生成 packages/shared 类型
pnpm lint                    # 根级 ESLint（含 type-aware 规则）
pnpm typecheck               # 全 workspace tsc --noEmit
pnpm build                   # 全量构建并复制 SQLite 迁移文件
pnpm test                    # server Vitest（单元 + 契约）
pnpm --filter @hmp/web test  # web Vitest
pnpm test:runtime            # 真实进程 HTTP / 重启 / 备份恢复冒烟
pnpm migration:up            # 执行 SQLite 迁移（迁移前自动 VACUUM INTO 备份）
```

后端架构审计（改动 `apps/server` 边界或跨上下文交互时必跑）：
```bash
pnpm --filter @hmp/server run audit:boundaries   # dependency-cruiser 边界检查
pnpm --filter @hmp/server run audit:purity       # 领域纯净度检查
pnpm --filter @hmp/server run audit:orphans      # knip 死代码/孤儿检测
```

## 架构红线

1. **DDD 端口反转**：`src/platform/**` 严禁直接导入 `src/contexts/**`；跨层端口实现统一在组合根 `apps/server/src/app.module.ts`（`PlatformPortsModule`）绑定。
2. **事务边界**：跨上下文写操作必须通过平台 `UNIT_OF_WORK` 并在 `AppModule` 注册对应上下文的 `txStores` 工厂，禁止绕过或私建第二事务循环。
3. **契约单一事实源**：以下 7 份 OpenAPI 文件是 `pnpm gen:types` 的直接构建输入，**不可删除或改名**：
   - `docs/specs/001-scaffold-identity-foundation/contracts/openapi.yaml`
   - `docs/specs/002-profile-policy/contracts/openapi.yaml`
   - `docs/specs/003-media-catalog/contracts/openapi.yaml`
   - `docs/specs/004-playback-resolver/contracts/openapi.yaml`
   - `docs/specs/005-pc-browsing-flow/contracts/openapi.yaml`
   - `docs/specs/010-online-vod/contracts/openapi.yaml`
   - `docs/specs/014-channel-logos/contracts/openapi.yaml`
4. **数据库迁移**：严禁对真实用户库执行 `migration:down` / `migration:drill`，只允许在独立临时 `DATA_DIR` 演练。
5. **前端规范**：
   - HeroUI v3 与 v2 API 差异显著，写组件前优先查官方 MCP/文档并对照 `DESIGN.md` 与 `apps/web/src/shared/theme/tokens.css`，勿凭记忆猜测 v2 属性。
   - 公共浏览布局（`PublicLayout`）与设置布局（`SettingsLayout`）职责分离；分期入口统一受 `apps/web/src/shared/feature-flags.ts` 控制（`VOD_ENABLED`、`PERSONAL_PREFS_ENABLED`）。
6. **项目专属 Skills**：涉及 OpenAPI 契约变更或后端 DDD 边界改动时，按需查阅 `.agents/skills/openapi-contract-sync/SKILL.md` 与 `.agents/skills/ddd-context-guard/SKILL.md`。
