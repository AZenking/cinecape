---
name: Cinecape Dark Theme (shadcn/ui, React Aria)
library: "shadcn/ui (React Aria Components)"
styles: "apps/web/src/shared/theme/semantic-tokens.css + tokens.css"
modes:
  - dark
---

# Cinecape 暗色主题设计契约

本文件是视觉实施契约。组件库为 shadcn/ui(React Aria 版),源码在
`apps/web/src/components/ui/`;主题变量由本仓库自有 CSS 维护
(`shared/theme/semantic-tokens.css` 基础契约 + `tokens.css` 项目覆盖),
数值移植自迁移前基线(3b70c86)的 HeroUI 3.2.6 暗色主题并经实测核对
(见 `docs/adr/0025-shadcn-ui-migration.md`)。

## Setup

样式经 `apps/web/src/globals.css` 引入:Tailwind CSS v4 在最前,
tw-animate-css 与 shadcn/tailwind.css 提供动画与工具类,主题层最后。
根元素固定暗色:`index.html` 的 `<html class="dark">`;不提供亮色覆盖。

```css
@import 'tailwindcss';
@import 'tw-animate-css';
@import 'shadcn/tailwind.css';
@import './shared/theme/index.css';
```

## Design Direction

- 暗色媒体界面基调:近黑画布 `#08090B`、卡片面 `#121317`、品牌琥珀金 `#F59E0B`、
  文字 zinc-100;琥珀底用近黑字(对比度 > 8:1),悬停提亮 amber-400。
- 以内容层级、留白、字号与表面层级建立秩序,不做装饰性堆砌。
- 一个强 accent 用于主操作/焦点/强调;状态色只表达语义。
- 交互键盘友好、焦点可见(全局 a11y 基线见 `shared/theme/a11y.css`)。

## Colors

产品代码只用语义 token 工具类;裸值仅供设计交接与视觉 QA。

| 角色 | Tailwind 工具类 | CSS 变量 | 暗色值 | 用途 |
| --- | --- | --- | --- | --- |
| 画布 | `bg-background text-foreground` | `--background`, `--foreground` | `#08090b`, `#f4f4f5` | 页面底与主内容 |
| 卡片面 | `bg-surface text-surface-foreground` | `--surface` | `#121317` | 卡片与非浮层容器 |
| 次级面 | `bg-surface-secondary` | `--surface-secondary` | `#18181b`(zinc-900) | 抬升面/胶囊底/输入底 |
| 三级面 | `bg-surface-tertiary` | `--surface-tertiary` | `#27272a`(zinc-800) | 再抬升一档 |
| 浮层面 | `bg-overlay text-overlay-foreground` | `--overlay` | `#121317` | 弹层/菜单/工具提示 |
| 遮罩 | `bg-backdrop` | `--backdrop` | `rgba(0,0,0,0.6)` | 弹层背景压暗 |
| 次级文字 | `text-muted` | `--muted` | `#a1a1aa`(zinc-400) | 支持性文字 |
| 中性操作 | `bg-default text-default-foreground` | `--default` | `#27272a`, `#f4f4f5` | 中性控件/选中底 |
| 品牌 | `bg-accent text-accent-foreground` | `--accent` | `#f59e0b`, `#09090b` | 主操作/焦点/强调 |
| 成功 | `bg-success text-success-foreground` | `--success` | oklch(0.7329 0.1935 150.81) | 正向结果 |
| 警示 | `bg-warning text-warning-foreground` | `--warning` | oklch(0.8203 0.1388 76.34) | 注意 |
| 危险 | `bg-danger text-danger-foreground` | `--danger` | oklch(0.594 0.1967 24.63) | 错误/破坏性操作 |
| 输入 | `bg-field text-field-foreground` | `--field-background` | `var(--surface-secondary)` | 输入控件底 |
| 描边 | `border-border` | `--border` | `rgb(255 255 255 / 0.1)` | 组件边界发丝线 |
| 分隔 | `border-separator` | `--separator` | `rgb(255 255 255 / 0.08)` | 安静结构分隔 |

hover/soft/焦点描边等派生档用 `color-mix()` 定义于 semantic-tokens.css,
工具类如 `bg-accent-hover`、`bg-accent-soft`、`text-accent-soft-foreground`、
`border-field-border-hover` 直接消费,不在组件里重造公式。
shadcn 语义变量别名(primary/card/popover/destructive/ring 等)见 globals.css。

**弱面语义冲突**:本仓库 `--accent` = 品牌琥珀金、`--muted` = 次级文字色,
与 shadcn 默认的「弱 hover 面/弱背景面」不同。shadcn 组件源码的弱面用法
按 SHADCN-NOTES 改写表落 surface-secondary/default 等表面 token;新装组件照做。

## Typography

系统字体栈(不引入 Geist 等字体),Tailwind 字号刻度;项目补充高密度元信息档:
`text-3xs` = 10px、`text-2xs` = 11px(定义于 tokens.css,时间轴/控制栏专用)。

- 主内容 `text-foreground`,支持性内容 `text-muted`。
- 时间/进度等变化数字用等宽数字(`hmp-tabular-nums` / `tabular-nums`)。
- 截断长名称必须同时提供完整可读名(title / aria-label / Tooltip 全名)。

## Layout

间距基数 `--spacing: 0.25rem`(4px 节奏);统一 Tailwind gap/padding,
相关控件视觉分组,宽阅读布局限宽,避免父子同向双重内边距。

## Shapes

圆角基数 `--radius: 0.5rem`(8px);输入圆角 `--field-radius: 10px`(tokens.css 覆盖)。
刻度定义于 semantic-tokens.css,禁止在别处重定义:

| 工具类 | 公式 | 值 |
| --- | --- | --- |
| `rounded-xs` | `calc(var(--radius) * 0.25)` | 2px |
| `rounded-sm` | `calc(var(--radius) * 0.5)` | 4px |
| `rounded-md` | `calc(var(--radius) * 0.75)` | 6px |
| `rounded-lg` | `calc(var(--radius) * 1)` | 8px |
| `rounded-xl` | `calc(var(--radius) * 1.5)` | 12px |
| `rounded-2xl` | `calc(var(--radius) * 2)` | 16px |
| `rounded-3xl` | `calc(var(--radius) * 3)` | 24px |
| `rounded-4xl` | `calc(var(--radius) * 4)` | 32px |
| `rounded-field` | `var(--field-radius)` | 10px |

组件圆角基线(迁移前实测):按钮/卡片/弹层/警报 24,徽章/弹层选项 16,
输入/选择触发器 10,标签列表 20/标签 24,开关轨道 12(sm 8)/滑块 8(sm 6),
勾选 6,工具提示 12,表格容器 20,头像 24(sm 16)。

## Elevation and Depth

- `shadow-surface` 卡片/抬升内容;`shadow-overlay` 浮层;`shadow-field` 输入控件。
- 暗色刻意去掉表面与输入阴影,浮层保留一圈细微内描边
  (`0 0 1px 0 rgba(255,255,255,0.3) inset`)。
- 不在已带阴影的组件上再叠自定义阴影。

## Components

- **Buttons**:语义 variant(default/secondary/ghost/outline/destructive),
  一个上下文一个主操作;几何 h-10/md:h-9(sm h-9/md:h-8),胶囊圆角。
- **Cards/Surfaces**:Card 结构化卡片、Surface 纯容器面;层级靠表面档与间距。
- **Forms**:RAC TextField/Form + ui/input + ui/label;描述/错误用 RAC
  `Text slot="description"`/`FieldError` 保持自动 aria 关联。
- **Overlays**:Dialog/AlertDialog/Drawer/Popover/DropdownMenu/Tooltip 均为
  RAC 弹层链,焦点管理/关闭/键盘行为原生;Dialog/Drawer 必须有 Title。
- **Status**:success/warning/danger 只表达语义,颜色必须配文字或可访问标签。
- **复合组件**:用导出成员组合,不以自定义 div 替代组件行为;保留 label/role/键盘。

## Interaction

- RAC 状态属性:`data-hovered`、`data-pressed`、`data-focus-visible`、
  `data-disabled`、`data-invalid`、`data-selected`。
- 每个交互元素键盘焦点可见:全局 outline 基线(2px,--focus,offset 2px)
  兜底一切组件(a11y.css);组件自身 ring 不替代该基线。
- 禁用态透明度 `--disabled-opacity: 0.5`,光标 not-allowed。
- 动效只为澄清状态变化;尊重 prefers-reduced-motion(全局收敛)。
- 图标只用 lucide-react,`data-icon` 标记,颜色 currentColor 继承。

## Do

- 先用 `components/ui` 现有组件与其 variant,再考虑自建。
- 语义 token 是实现把手,裸值只供参考。
- 同一 token 贯穿亮暗,由 CSS 求值(当前仅暗色)。
- 状态(激活/选中/加载/失效/禁用)可见且可访问。

## Don't

- 有语义 token/工具类时不硬编码颜色、阴影、圆角、间距。
- 不用裸中性色类(`gray-*`)替代语义表面/文字 token。
- 不只靠颜色传达状态或层级。
- 不混用无关的圆角/内边距/阴影体系。
- 不让静态内容看起来可交互(悬停/按压效果)。
- 不引入 `@heroui/*`(ESLint 禁止)或第二套组件库/主题变量/字体。

## Source of Truth

- 主题变量:`apps/web/src/shared/theme/semantic-tokens.css`(基础契约)
  与 `tokens.css`(项目覆盖)。
- 组件源码:`apps/web/src/components/ui/`。
- 写法约定:`apps/web/src/shared/theme/SHADCN-NOTES.md`。
- 迁移决策:`docs/adr/0025-shadcn-ui-migration.md`。

本文件与组件源码不一致时,以源码与其计算值为准。