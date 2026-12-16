# shadcn/ui(React Aria 版)组件写法约定(SHADCN-NOTES)

- 组件库:shadcn/ui(React Aria 版),源码在 `apps/web/src/components/ui/`,
  全部基于 `react-aria-components`(固定 1.22.1,单一 RAC 实例,勿升级出第二份拷贝)。
  无运行时组件库依赖;HeroUI 已整体移除,迁移决策见 `docs/adr/0025-shadcn-ui-migration.md`。
- **API 以组件源码为准**:不凭 Radix/Base UI/HeroUI 的经验推断 props;
  本文件只记录跨组件的通用约定。

## 1. 交互属性(RAC 契约)

交互组件一律 RAC 名:`onPress`/`onPressStart`/`onPressEnd`、`isDisabled`、`isPending`、
`isSelected`、`selectedKey(s)`、`onSelectionChange`、`onChange`、`textValue`、`slot`、
`data-*` 状态属性。不转 `onClick`/`disabled`。
唯一例外:InputOTP 的 `isDisabled/isInvalid` → 原生 `disabled`/`aria-invalid`
(input-otp 库原生 prop,范例 `shared/ui/pin-field.tsx`)。

## 2. 样式与主题

1. **导入顺序**:globals.css 中 `@import 'tailwindcss'` 在最前,tw-animate-css 与
   shadcn/tailwind.css 次之,主题层(`shared/theme/index.css`)最后。
2. **layer 结构**:Tailwind v4 声明 theme, base, components, utilities;
   shadcn 组件样式是 utilities 层工具类。全局 a11y 基线在 base/utilities 层
   (焦点基线带 important 强化,见 a11y.css)。
3. **语义 token 单一事实源**:`semantic-tokens.css`(基础契约,数值移植自迁移前
   基线 3b70c86 的 HeroUI 3.2.6 暗色主题)+ `tokens.css`(项目覆盖:品牌琥珀金、
   输入描边/底色/圆角 10px、--hmp-* 别名)。命名:无后缀 = 背景色,
   `-foreground` = 该背景上的文字色。禁止硬编码颜色/第二套主题变量/字体。
4. **圆角刻度**:`--radius-xs…4xl` = 0.25/0.5/0.75/1/1.5/2/3/4 倍 `--radius`(.5rem),
   定义在 semantic-tokens.css,禁止在别处重定义;输入类用 `rounded-field`(10px)。
5. **暗色**:根元素 `index.html <html class="dark">` 固定暗色;dark 变体
   (.dark 类优先、系统偏好兜底)定义在 semantic-tokens.css;不提供亮色覆盖。

### 弱面语义冲突改写表(新装 shadcn 组件照做)

本仓库 `--accent` = 品牌琥珀金、`--muted` = 次级文字色,与 shadcn 默认的
「弱 hover 面/弱背景面」不同。shadcn 组件源码中的弱面用法按下表改写:

| shadcn 原类 | 本仓库改写为 | 范例 |
| --- | --- | --- |
| `bg-muted`(弱背景) | `bg-surface-secondary` | `components/ui/empty.tsx` EmptyMedia |
| `hover:bg-muted` / `aria-expanded:bg-muted`(弱 hover) | `hover:bg-default` / `aria-expanded:bg-default` | `components/ui/button.tsx` ghost |
| `bg-muted/50`(footer 弱面) | `bg-surface-secondary/50` | `components/ui/dialog.tsx` DialogFooter |
| `text-muted-foreground` | 不改(已映射到 `--muted`) | globals.css 别名 |
| `bg-accent`(弱 hover 语义时) | `bg-default` | dropdown/select/tabs |
| `text-accent` / `bg-accent`(品牌语义时) | 不改 | `shared/ui/loading.tsx` Spinner |
| `bg-input/30`(输入/槽位暗底) | `bg-surface-secondary` | `components/ui/input.tsx`、`input-otp.tsx` |
| `bg-input/50` / `bg-input/80`(禁用底) | `bg-surface-secondary/50` / `/80` | `components/ui/textarea.tsx` |
| `not-data-selected:bg-input` / `data-unchecked:bg-input`(开关轨道) | `bg-default` | `components/ui/switch.tsx` |
| `focus:bg-accent` / `data-open:bg-accent` / `data-focused:bg-accent`(菜单/选项弱 hover) | `focus:bg-default` 等,配套 text-accent-foreground→text-default-foreground | `components/ui/dropdown-menu.tsx`、`select.tsx` |

## 3. 结构约束

1. **role / aria-label / data-testid / 键盘行为是测试契约**,改动不得破坏
   (单测靠这些定位)。弹层可访问名来自 DialogTitle(RAC Heading slot="title");
   data-testid/aria-label 落到 role 元素(dialog/alert-dialog)。
2. **Dialog/Sheet/Drawer 必须有 Title;Avatar 必须有 Fallback;图标加 `data-icon`;
   间距用 `gap-*` 不用 `space-y-*`。**
3. **Toast 一律经 `useAppToast`/`AppToastRegion`(Sonner)**,应用根部唯一挂载
   (`app/providers.tsx`);禁止另挂 Toaster。`useAppToast` 返回
   { success, error, warning(opts: description/actionLabel/onAction), info },返回 string id。
4. **非模态浮层不包 Dialog**:播放面(fixed div + role="dialog" + aria-modal="false")
   保持原结构;模态遮罩链会把页面 aria-hidden + inert。
5. **SelectItem 必须包在 SelectGroup 里**;SelectTrigger 内置箭头;
   SelectContent=Popover+ListBox。DropdownMenu 本身=Popover+Menu(无 Content 成员);
   Popover 即内容容器(无 PopoverContent);TooltipTrigger 包两个 children(触发元素+Tooltip)。
6. **TextField 内**描述/错误用 RAC `Text slot="description"`/`FieldError`(自动 aria 关联);
   Input/Label 用 ui/input、ui/label。

## 4. 自建组件(registry 无 React Aria 对应物)

| 组件 | 说明 |
| --- | --- |
| `drawer.tsx` | registry 的 aria drawer 实为 Base UI 实现,与「仅 RAC」约束冲突,弃用;自建复合 API:Backdrop/Content/Dialog/CloseTrigger/Header/Heading/Body/Footer;缺省 placement bottom;左右缺省 w-80 sm:w-96,调用方宽度直接生效 |
| `scroll-shadow.tsx` | 滚动边缘渐隐;scroll-fade-x/y(CSS scroll-driven mask);根节点带 `scroll-shadow` 标记类(position:relative,见 globals.css)与状态数据属性 |
| `surface.tsx` | 纯容器面,variant default/transparent/secondary/tertiary |
| `header.tsx` | RAC Header,ListBox.Section 组头 |
| `list-box.tsx` | RAC ListBox 复合 API:ListBox/Section/Item/ItemIndicator |

## 5. 视觉基线

组件几何/颜色取迁移前基线(3b70c86)计算值,实测核对记录见
`docs/adr/0025-shadcn-ui-migration.md` 与 DESIGN.md「Shapes」节。
只说明视觉基线出处的注释保留;描述 HeroUI 用法/props 对应关系的注释已随迁移删除。