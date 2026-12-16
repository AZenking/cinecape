# ADR-0025：PC 端基础组件迁移至 shadcn/ui（React Aria 版）并移除 HeroUI

- 状态：Accepted（2026-12-16，集成批收尾）
- 日期：2026-12-16
- 适用版本：V1.x
- 依据：维护者迁移指令；宪章 v1.11.0 技术约束 5、8；基础批修复报告与迁移前基线 `3b70c86`
- 关联：[ADR-0004](0004-technology-stack.md)、[ADR-0013](0013-frontend-data-layer-and-ui-kit.md)、[ADR-0018](0018-player-control-surface.md)、`apps/web/src/components/ui/`、`apps/web/src/shared/theme/`、`design/guide-redesign-spec.md`

## Context

ADR-0004 §6 选定 HeroUI v3（`@heroui/react` + `@heroui/styles`，React Aria 底座）为基础组件库。
迁移前基线 `3b70c86` 上，页面按批次（设置 A/B、lite、直播/EPG/播放）逐步改写为
shadcn/ui（React Aria 版）组件：源码进仓库（`apps/web/src/components/ui/`），按本仓库
视觉基线定制，`role`/`aria-label`/`data-testid`/键盘行为保持不变。集成审查发现 Separator、
输入控件、裸色工具类与主题契约不一致，宪章与设计文档仍强制 HeroUI v3；master 侧以
`14f3140` 完成主题契约、裸色替换、ADR 与宪章 v1.11.0 修订。合并完成后，工程内已无任何
`@heroui` 源码导入，`@heroui` 依赖、迁移工具与 heroui skill 已整体移除。

历史 ADR 保留当时决策事实，其 HeroUI 专属选型由本 ADR 明确取代。

## Decision

1. **唯一基础组件库**：shadcn/ui（React Aria 版，`react-aria-components` 固定 1.22.1
   单一实例）。组件源码在 `apps/web/src/components/ui/`，registry 无 React Aria
   对应物的组件自建（drawer/scroll-shadow/surface/header/list-box）。写法约定见
   `apps/web/src/shared/theme/SHADCN-NOTES.md`。
2. **依赖移除与防回流**：`apps/web/package.json` 删除 `@heroui/react`、`@heroui/styles`
   与 `tailwind-variants`；锁文件经 pnpm install 再生；ESLint `no-restricted-imports`
   禁止 `@heroui/*`；`scripts/migration/`（codemod/残留检查/迁移说明）与
   `.agents`/`.cursor`/`.opencode` 的 heroui-react skill、`.heroui-docs` 缓存删除。
3. **交互底座不变**：继续使用 React Aria 的焦点管理、键盘交互、`onPress`、禁用与
   验证语义；禁止以原生 `<select>`、`<dialog>`、`<progress>` 等控件替代合规组件。
4. **主题契约单一事实源**：语义值集中在 `apps/web/src/shared/theme/`，由
   `apps/web/src/globals.css` 映射为 Tailwind 工具类。Separator 使用 `bg-separator`；
   输入、文本域与选择触发框使用 `bg-field`、`hover:bg-field-hover`、`focus:bg-field-focus`，
   禁用与 invalid 状态继续使用同一 field 契约。
5. **迁移前视觉基线**：以提交 `3b70c86` 的暗色实测为准。HeroUI secondary Input（以及
   secondary Select）实际消费 `--default`（`#27272a`），因此 `--field-background` 对齐
   `var(--default)`，`--field-hover` 对齐 `var(--default-hover)`、`--field-focus` 对齐
   `var(--field-background)`，而不是 `--surface-secondary`（`#18181b`）。主题契约逐值移植
   迁移前 HeroUI 3.2.6 暗色主题值，字段控件统一走 `bg-field` 契约。
6. **禁止裸色工具类**：业务组件使用 `bg-surface`、`bg-background`、`text-foreground`、
   `text-muted-foreground`、`border-border`、`border-separator`、`bg-field` 等语义 token；
   确需透明度时使用语义 token 的透明度变体，不直接引用 `white`、`black`、`neutral` 或
   其他原始调色板。
7. **Toast 与 a11y**：仅 Sonner 一条队列（`useAppToast`/`AppToastRegion`）；`shared/theme/a11y.css`
   按 Tailwind v4 layer 与 shadcn/RAC 重写，五条约束不变（键盘焦点可见、错误不只靠颜色、
   截断有完整可读名、时间等宽数字、prefers-reduced-motion）。
8. **文档核验基线**：UI 实施以 `shadcn` skill、仓库 `DESIGN.md`、
   `apps/web/src/shared/theme/` token 文件及对应已接受规格共同核验。`DESIGN.md` 与
   `AGENTS.md` 中 HeroUI 专属历史表述不再作为组件 API 基线。

## 历史 ADR 替代范围

| 历史 ADR | 保留事实 | 本 ADR 取代的 HeroUI 专属内容 |
|---|---|---|
| [ADR-0004 技术栈](0004-technology-stack.md) | React 19 + Vite + Tailwind CSS v4、单体仓库、暗色优先与媒体自建组件方向 | 前端基础组件库采用 HeroUI v3 的选型 |
| [ADR-0013 前端数据层与 UI Kit](0013-frontend-data-layer-and-ui-kit.md) | React Query 唯一服务端数据层、查询键与身份隔离、共享 Hooks 规则 | UI 组件采用 HeroUI v3 复合组件写法的要求 |
| [ADR-0018 播放器控制面](0018-player-control-surface.md) | 自绘控制栏、原地换流、直播切台、mini 播放器与身份覆盖层行为 | 控制栏组件映射、HeroUI 能力缺口表及 HeroUI 合规扫描结论 |

上表仅取代 UI Kit 与组件映射；数据层、播放状态机、授权边界、频道中心制与验收事实
继续有效。历史 ADR 不删除、不改写。

## Migration status

迁移已完成（基础批 + settings A/B + lite + live/EPG/playback + 集成批）。
工程内 `@heroui` 源码导入为 0，`@heroui/react`、`@heroui/styles` 与 `tailwind-variants`
已从依赖移除，迁移工具、heroui-react skill 与 `.heroui-docs` 缓存已删除。
ESLint `no-restricted-imports` 作为防回流门禁保留。当前不存在待迁移的 HeroUI 页面
或保留中的 HeroUI 依赖。

## 宪章对齐

`.specify/memory/constitution.md` 已随 master 提交 `14f3140` 修订至 v1.11.0：
技术约束第 5 条改为 shadcn/ui（React Aria 版）优先、严禁引入或继续使用 `@heroui/*`；
第 8 条改用 `shadcn` skill、`DESIGN.md` 与仓库主题 token 作为核验基线；第 9 条同步
组件库引用；并新增 1.11.0 修订记录。历史 ADR 保留原文，其 HeroUI 专属选型由本
ADR 明确取代。

## Alternatives considered

- **继续以 HeroUI 为基线**：与共享控制组件已迁移到 shadcn/ui 的现实冲突，会长期维持
  双组件 API 与双主题来源，否决。
- **保留 HeroUI 双库并存**：页面批已全部迁完，双库只剩维护成本与回流风险，弃。
- **直接全仓一次性迁移**（原分批迁移方案）：认证、目录、EPG、直播与设置页行为面广，
  已通过设置 A/B、lite、直播/EPG/播放分批迁移并完成收尾；后续新增 UI 不再走迁移路径。
- **改用 Radix/Base UI 版 shadcn/ui**：与本仓库「仅 React Aria、单一 RAC 实例」约束冲突
  （焦点/键盘/TV 友好底座），否决；registry 的 Base UI drawer 因此自建替代。
- **主题变量重写为 shadcn 默认刻度**：会整体漂移迁移前观感；逐值移植基线契约并实测核对，
  保证视觉零漂移。

## Consequences

- 新增 UI 只有一套组件 API 与一套主题契约，无运行时组件库依赖，单一 RAC 实例，
  组件源码可审计可定制，视觉基线逐值对齐 `3b70c86`。
- 代价：组件维护责任进仓库（升级/修复自行处理）；新装 shadcn 组件须按 SHADCN-NOTES
  的弱面改写表定制；ESLint 硬门禁防止 `@heroui` 回流。
- 历史 ADR 继续可审计；无服务端/存储/契约变更，无数据迁移。

## Migration and rollback

迁移已完成。回滚 = `git revert` 相应提交并恢复 `package.json`/锁文件；无服务端/存储/
契约变更，无数据迁移。

## Verification

- 静态门禁：`pnpm typecheck`、`pnpm lint`（含 `@heroui` 防回流探针）、`pnpm build`；
  构建 CSS 无 heroui 引用。
- 测试：`pnpm test` 全量 Vitest，与改动前基线（`3b70c86` 及 190 文件基线）对照并区分
  既有失败。
- 主题/组件计算值核对基础批报告 P1-1/P2-6：button 24、input/textarea/select 触发器 10、
  badge 16、card 24、dialog/alert-dialog 24、tabs list 20/trigger 24、switch 轨道 12（sm 8）
  /滑块 8（sm 6）、checkbox 6、tooltip 12、select/dropdown 弹层 24/项 16、table 20、
  avatar 24（sm 16）、alert 24；输入框底色 `rgb(39, 39, 42)`（`--default`），弹窗内部
  间距 16px，手机 Select 触发器高度 42px。
- a11y 键盘走查：`/live` Tab 14 站焦点环 2px solid accent（offset 2px）、设置侧栏
  ListBox option（`data-focus-visible` 通道）、`/settings/epg` Switch、
  `/settings/governance` Select（Enter 开、方向键移动、Esc 关）；错误登录出 `role=alert`
  文本；截断探针保留 ellipsis + 完整 `aria-label`；时间数字 `tabular-nums`；
  reduced-motion 上下文动画/过渡收敛 0.01ms、`scroll-behavior: auto`。
