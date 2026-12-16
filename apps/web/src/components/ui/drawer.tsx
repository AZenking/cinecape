import * as React from 'react';
import {
  composeRenderProps,
  Dialog as DialogPrimitive,
  Heading,
  ModalOverlay as ModalOverlayPrimitive,
  Modal as ModalPrimitive,
  type DialogProps,
  type ModalOverlayProps,
} from 'react-aria-components';
import { XIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { OVERLAY_VARIANT_CLASS, type OverlayVariant } from '@/components/ui/dialog';

/**
 * Drawer —— 自建(React Aria 版)。
 * registry 的 aria drawer 实为 Base UI 实现(@base-ui/react/drawer),与本仓库
 * 「仅 React Aria、单一 RAC 实例」约束冲突,故不采用;此处基于 RAC
 * ModalOverlay/Modal/Dialog 自建,复合 API:
 * Backdrop/Content/Dialog/CloseTrigger/Header/Heading/Body/Footer。
 * role/aria/键盘行为为 RAC 原生。
 */

/** isDismissable 缺省 true(点遮罩/Esc 关闭);传 false 可禁用。 */
function DrawerBackdrop({
  className,
  children,
  isDismissable = true,
  variant = 'opaque',
  ...props
}: ModalOverlayProps & { variant?: OverlayVariant }) {
  return (
    <ModalOverlayPrimitive
      data-slot="drawer-overlay"
      isDismissable={isDismissable}
      className={cn(
        'fixed inset-0 isolate z-50 duration-200 data-entering:animate-in data-entering:fade-in-0 data-exiting:animate-out data-exiting:fade-out-0',
        OVERLAY_VARIANT_CLASS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </ModalOverlayPrimitive>
  );
}

type DrawerPlacement = keyof typeof DRAWER_PLACEMENT_CLASS;

/** Content 的方位传给 Dialog:面板宽度默认值随方位而定,调用方 className 可覆盖。 */
const DrawerPlacementContext = React.createContext<DrawerPlacement>('bottom');

const DRAWER_PLACEMENT_CLASS = {
  right:
    'inset-y-0 right-0 h-full data-exiting:slide-out-to-right',
  left:
    'inset-y-0 left-0 h-full data-exiting:slide-out-to-left',
  top: 'inset-x-0 top-0 w-full max-h-[85vh] rounded-b-2xl data-exiting:slide-out-to-top',
  bottom:
    'inset-x-0 bottom-0 w-full max-h-[85vh] rounded-t-2xl data-exiting:slide-out-to-bottom',
} as const;

/** 边框落在 Dialog(聚焦元素)上,焦点框才能贴面板外框;圆角继承 Content。 */
const DRAWER_DIALOG_BORDER_CLASS = {
  right: 'border-l',
  left: 'border-r',
  top: 'border-b',
  bottom: 'border-t',
} as const;

/** 面板宽度视觉基线(迁移前 drawer.css):左右 w-80 sm:w-96(max-w-[85vw]),上下满宽。
    调用方 className 带 w-* 时让位缺省宽度,
    保证 w-[420px] 这类显式宽度直接生效(不被 sm:w-96 截断)。 */
const DRAWER_DIALOG_WIDTH_CLASS = {
  left: 'w-80 sm:w-96',
  right: 'w-80 sm:w-96',
  top: 'w-full',
  bottom: 'w-full',
} as const;

const DRAWER_DIALOG_MAX_WIDTH_CLASS = {
  left: 'max-w-[85vw]',
  right: 'max-w-[85vw]',
  top: '',
  bottom: '',
} as const;

function DrawerContent({
  className,
  children,
  placement = 'bottom',
  ...props
}: React.ComponentProps<typeof ModalPrimitive> & { placement?: DrawerPlacement }) {
  return (
    <ModalPrimitive
      data-slot="drawer-content"
      data-placement={placement}
      className={cn(
        'fixed z-50 flex flex-col bg-popover text-sm text-popover-foreground shadow-lg outline-none duration-200 data-exiting:animate-out data-exiting:fade-out-0',
        DRAWER_PLACEMENT_CLASS[placement],
        className,
      )}
      {...props}
    >
      {composeRenderProps(children, (resolvedChildren) => (
        <DrawerPlacementContext.Provider value={placement}>{resolvedChildren}</DrawerPlacementContext.Provider>
      ))}
    </ModalPrimitive>
  );
}

function DrawerDialog({ className, ...props }: DialogProps) {
  const placement = React.useContext(DrawerPlacementContext);
  const callerHasWidth = /(?:^|\s)w-/.test(className ?? '');
  return (
    <DialogPrimitive
      data-slot="drawer"
      className={cn(
        'flex h-full min-h-0 flex-col gap-2 rounded-[inherit] p-6 outline-none [display:inherit]',
        DRAWER_DIALOG_BORDER_CLASS[placement],
        callerHasWidth ? '' : DRAWER_DIALOG_WIDTH_CLASS[placement],
        DRAWER_DIALOG_MAX_WIDTH_CLASS[placement],
        className,
      )}
      {...props}
    />
  );
}

/** slot="close" 由 RAC Dialog 消费 → onOpenChange(false),与 Esc/遮罩同一关闭收口。 */
function DrawerCloseTrigger({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      slot="close"
      data-slot="drawer-close"
      variant="ghost"
      size="icon-sm"
      aria-label="关闭"
      className={cn('absolute end-2 top-2', className)}
      {...props}
    >
      <XIcon data-icon aria-hidden="true" />
    </Button>
  );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-header"
      className={cn('flex flex-col gap-3', className)}
      {...props}
    />
  );
}

function DrawerHeading({ className, ...props }: React.ComponentProps<typeof Heading>) {
  return (
    <Heading
      slot="title"
      data-slot="drawer-title"
      className={cn('text-base leading-none font-semibold', className)}
      {...props}
    />
  );
}

function DrawerBody({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-body"
      className={cn('min-h-0 flex-1 overflow-y-auto', className)}
      {...props}
    />
  );
}

function DrawerFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn('mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

const Drawer = Object.assign(DrawerBackdrop, {
  Backdrop: DrawerBackdrop,
  Content: DrawerContent,
  Dialog: DrawerDialog,
  CloseTrigger: DrawerCloseTrigger,
  Header: DrawerHeader,
  Heading: DrawerHeading,
  Body: DrawerBody,
  Footer: DrawerFooter,
});

export {
  Drawer,
  DrawerBackdrop,
  DrawerContent,
  DrawerDialog,
  DrawerCloseTrigger,
  DrawerHeader,
  DrawerHeading,
  DrawerBody,
  DrawerFooter,
};