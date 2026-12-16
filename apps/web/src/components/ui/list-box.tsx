import {
  ListBox as ListBoxPrimitive,
  ListBoxItem as ListBoxItemPrimitive,
  ListBoxSection as ListBoxSectionPrimitive,
  SelectionIndicator,
  type ListBoxItemProps,
  type ListBoxProps,
  type ListBoxSectionProps,
} from 'react-aria-components';
import type * as React from 'react';
import { CheckIcon } from 'lucide-react';
import { cn } from 'cn';

/**
 * ListBox —— 直接基于 react-aria-components ListBox(shadcn 无独立 ListBox 组件):
 * role=listbox/option、selectionMode、selectedKeys、onSelectionChange、
 * 方向键/Enter 键盘行为均为 RAC 原生。
 * 复合 API:ListBox / ListBox.Section / ListBox.Item / ListBox.ItemIndicator。
 */
function ListBoxRoot<T extends object>({ className, ...props }: ListBoxProps<T>) {
  return (
    <ListBoxPrimitive
      data-slot="list-box"
      className={cn('relative w-full overflow-clip p-1 outline-none [&>*+*]:mt-1', className)}
      {...props}
    />
  );
}

function ListBoxSection({ className, ...props }: ListBoxSectionProps<object>) {
  return (
    <ListBoxSectionPrimitive
      data-slot="list-box-section"
      className={cn('flex flex-col gap-1', className)}
      {...props}
    />
  );
}

function ListBoxItem({ className, ...props }: ListBoxItemProps) {
  return (
    <ListBoxItemPrimitive
      data-slot="list-box-item"
      className={cn(
        // 缺省几何取迁移前视觉基线(min-h-9 px-2 py-1.5 gap-3,按下 scale 0.98;
        // 带指示器时 pe-7;指针悬停 bg-default,键盘聚焦焦点环);
        // 调用方 className 经 cn 覆盖(如 SettingsLayout 侧栏 min-h-10 px-3)。
        'relative flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 outline-none active:scale-[0.98] data-[pressed=true]:scale-[0.98] hover:bg-default data-focus-visible:ring-2 data-focus-visible:ring-focus data-focus-visible:ring-offset-2 data-focus-visible:ring-offset-background has-[[data-slot=list-box-item-indicator]]:pr-7',
        className,
      )}
      {...props}
    />
  );
}

/**
 * 选中指示:容器恒渲染(对齐 HeroUI list-box-item__indicator,绝对定位 end-2,
 * 供项的 has-[…] pe-7 命中),对勾仅选中时渲染(RAC SelectionIndicator)。
 */
function ListBoxItemIndicator({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectionIndicator>) {
  return (
    <span
      data-slot="list-box-item-indicator"
      aria-hidden="true"
      className={cn('pointer-events-none absolute end-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center', className)}
    >
      <SelectionIndicator
        className="flex items-center [&_svg:not([class*='size-'])]:size-4"
        {...props}
      >
        {children ?? <CheckIcon data-icon aria-hidden="true" />}
      </SelectionIndicator>
    </span>
  );
}

const ListBox = Object.assign(ListBoxRoot, {
  Section: ListBoxSection,
  Item: ListBoxItem,
  ItemIndicator: ListBoxItemIndicator,
});

export { ListBox, ListBoxRoot, ListBoxSection, ListBoxItem, ListBoxItemIndicator };