"use client"

import * as React from "react"
import { cn } from "cn"
import {
  Dialog as DialogPrimitive,
  DialogTrigger as DialogTriggerPrimitive,
  Heading,
  ModalOverlay as ModalOverlayPrimitive,
  Modal as ModalPrimitive,
  type DialogProps as DialogPrimitiveProps,
  type DialogTriggerProps as DialogTriggerPrimitiveProps,
  type ModalOverlayProps as ModalOverlayPrimitiveProps,
} from "react-aria-components"

import { Button } from "@/components/ui/button"

/** 关闭图标取迁移前基线(CloseButton)的 16px 描边路径,与 HeroUI CloseIcon 同几何。 */
function DialogCloseIcon() {
  return (
    <svg
      aria-hidden="true"
      data-icon
      data-slot="close-button-icon"
      fill="none"
      height="16"
      width="16"
      viewBox="0 0 16 16"
      xmlns="http://www.w3.org/2000/svg"
      className="size-4"
    >
      <path
        clipRule="evenodd"
        fillRule="evenodd"
        fill="currentColor"
        d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06Z"
      />
    </svg>
  )
}

function DialogTrigger({ ...props }: DialogTriggerPrimitiveProps) {
  return <DialogTriggerPrimitive data-slot="dialog-trigger" {...props} />
}

function DialogClose({
  className,
  variant = "outline",
  size = "default",
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      slot="close"
      data-slot="dialog-close"
      variant={variant}
      size={size}
      className={cn(className)}
      {...props}
    >
      {/* 缺省子节点:与内置关闭按钮同款图标 + 读屏文案,自闭合调用不再渲染空钮 */}
      {children ?? (
        <>
          <DialogCloseIcon />
          <span className="sr-only">Close</span>
        </>
      )}
    </Button>
  )
}

/** 遮罩变体:opaque 缺省;blur 仅视觉基线带模糊的弹层用(迁移前 Modal.Backdrop 观感)。 */
const OVERLAY_VARIANT_CLASS = {
  opaque: "bg-backdrop",
  blur: "bg-backdrop supports-backdrop-filter:backdrop-blur-md",
  transparent: "bg-transparent",
} as const

type OverlayVariant = keyof typeof OVERLAY_VARIANT_CLASS

function DialogOverlay({
  className,
  children,
  variant = "opaque",
  ...props
}: Omit<ModalOverlayPrimitiveProps, "className" | "children"> & {
  className?: string
  children: React.ReactNode
  variant?: OverlayVariant
}) {
  return (
    <ModalOverlayPrimitive
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 duration-100 data-entering:animate-in data-entering:fade-in-0 data-exiting:animate-out data-exiting:fade-out-0",
        OVERLAY_VARIANT_CLASS[variant],
        className
      )}
      {...props}
    >
      {children}
    </ModalOverlayPrimitive>
  )
}

function Dialog({
  className,
  children,
  showCloseButton = true,
  isDismissable = true,
  variant = "opaque",
  "data-testid": dataTestId,
  "aria-label": ariaLabel,
  ...props
}: Omit<ModalOverlayPrimitiveProps, "className" | "children"> &
  Pick<React.ComponentProps<typeof ModalPrimitive>, "isDismissable"> & {
    className?: string
    children: React.ReactNode
    showCloseButton?: boolean
    variant?: OverlayVariant
    "data-testid"?: string
    "aria-label"?: string
  }) {
  return (
    <DialogOverlay isDismissable={isDismissable} variant={variant} {...props}>
      <ModalPrimitive
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100%-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-clip rounded-3xl bg-popover text-sm text-popover-foreground shadow-overlay duration-100 outline-none data-entering:animate-in data-entering:fade-in-0 data-entering:zoom-in-95 data-exiting:animate-out data-exiting:fade-out-0 data-exiting:zoom-out-95 sm:max-h-[calc(100%-5rem)] sm:max-w-sm",
          className
        )}
      >
        {/* data-testid/aria-label 落到 role=dialog 元素(测试定位契约);
            aria-labelledby/describedby 不转发,由 RAC 接 slot=title/description。 */}
        {/* 内边距/滚动/圆角都在内层:内层盒与外框重合,RAC 聚焦元素的 a11y 焦点框
            落在弹窗外框上且随外框圆角;外框不裁剪,长内容在内层滚动、页脚常驻。 */}
        {/* 区块间距对齐 HeroUI Modal 层级(非面板统一 gap):Header→Body 8px、
            Body/Header→Footer 20px、Body p-[3px] -mx-[3px];面板自身默认无 gap。
            迁移期页脚也可能写成 Dialog 根下的 justify-end 操作行,同样按 Footer 20px 对齐。 */}
        <DialogPrimitive
          data-slot="dialog"
          data-testid={dataTestId}
          aria-label={ariaLabel}
          className="flex min-h-0 flex-1 flex-col gap-0 overflow-y-auto overscroll-contain rounded-[inherit] p-6 outline-none [&_[data-slot=dialog-header]+*:not([class*='pt-'])]:pt-[3px] [&_[data-slot=dialog-header]+*]:mt-2 [&_[data-slot=dialog-header]+*]:-mx-[3px] [&_[data-slot=dialog-header]+*]:px-[3px] [&_[data-slot=dialog-header]+*]:pb-[3px] [&_[data-slot=dialog-header]~*[class~=justify-end]]:mt-5 [&_[data-slot=dialog-footer]]:mt-5"
        >
          {children}
          {showCloseButton && (
            <DialogClose
              variant="ghost"
              className="absolute end-4 top-4 text-muted"
              size="icon"
            >
              <DialogCloseIcon />
              <span className="sr-only">Close</span>
            </DialogClose>
          )}
        </DialogPrimitive>
      </ModalPrimitive>
    </DialogOverlay>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-6 -mb-6 mt-3 flex flex-col-reverse gap-2 rounded-b-3xl border-t bg-surface-secondary/50 px-6 py-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && <DialogClose variant="outline">Close</DialogClose>}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Heading>, "slot">) {
  return (
    <Heading
      slot="title"
      data-slot="dialog-title"
      className={cn(
        "text-base font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "slot">) {
  return (
    <div
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  type DialogPrimitiveProps,
  type DialogTriggerPrimitiveProps,
  type OverlayVariant,
  OVERLAY_VARIANT_CLASS,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogTitle,
  DialogTrigger,
}
