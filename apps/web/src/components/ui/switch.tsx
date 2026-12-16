"use client"

import { cn } from "cn"
import {
  composeRenderProps,
  Switch as SwitchPrimitive,
  type SwitchProps as SwitchPrimitiveProps,
} from "react-aria-components"

/**
 * Switch —— RAC Switch 单组件(结构取迁移前视觉基线):
 * 根 label 宽度自适应(inline-flex items-center gap-3,文字即 children),
 * 轨道是独立子元素(switch-control,尺寸/底色/焦点环都在轨道上),
 * 滑块在轨道内。不传 children 时与轨道单独呈现一致;传文字时文字在轨道右侧,
 * 不会被塞进固定宽度的轨道盒。
 */
function Switch({
  className,
  size = "default",
  children,
  ...props
}: SwitchPrimitiveProps & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative flex shrink-0 cursor-pointer items-center gap-3 text-sm font-medium outline-none transition-all after:absolute after:-inset-x-3 after:-inset-y-2 after:bg-transparent! data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        className
      )}
      {...props}
    >
      {composeRenderProps(children, (children, { isSelected }) => (
        <>
          <span
            data-slot="switch-control"
            className="relative inline-flex shrink-0 items-center overflow-hidden rounded-xl border-0 border-border transition-all group-not-data-selected/switch:bg-default group-data-selected/switch:bg-primary group-data-[size=default]/switch:h-5 group-data-[size=default]/switch:w-10 group-data-[size=sm]/switch:h-4 group-data-[size=sm]/switch:w-8 group-data-[size=sm]/switch:rounded-lg group-focus-visible/switch:border-ring group-focus-visible/switch:ring-3 group-focus-visible/switch:ring-ring/50 group-data-focus-visible/switch:border-ring group-data-focus-visible/switch:ring-3 group-data-focus-visible/switch:ring-ring/50 group-aria-invalid/switch:border-destructive group-aria-invalid/switch:ring-3 group-aria-invalid/switch:ring-destructive/20 dark:group-aria-invalid/switch:border-destructive/50 dark:group-aria-invalid/switch:ring-destructive/40"
          >
            <span
              data-slot="switch-thumb"
              data-selected={isSelected || undefined}
              style={
                isSelected
                  ? {
                      boxShadow:
                        '0 0 5px 0 color-mix(in srgb, var(--black) 2%, transparent), 0 2px 10px 0 color-mix(in srgb, var(--black) 6%, transparent), 0 0 1px 0 color-mix(in srgb, var(--black) 30%, transparent)',
                    }
                  : undefined
              }
              className="pointer-events-none block ms-0.5 bg-background ring-0 transition-transform group-data-[size=default]/switch:h-4 group-data-[size=default]/switch:w-[22px] group-data-[size=default]/switch:rounded-lg group-data-[size=default]/switch:not-data-selected:translate-x-0 group-data-[size=default]/switch:data-selected:translate-x-[14px] group-data-[size=sm]/switch:h-3 group-data-[size=sm]/switch:w-[16.5px] group-data-[size=sm]/switch:rounded-md group-data-[size=sm]/switch:not-data-selected:translate-x-0 group-data-[size=sm]/switch:data-selected:translate-x-[11.5px] dark:not-data-selected:bg-[var(--white)] dark:data-selected:bg-primary-foreground"
            />
          </span>
          {children}
        </>
      ))}
    </SwitchPrimitive>
  )
}

export { Switch }
