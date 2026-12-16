import type * as React from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/**
 * Sonner Toaster(shadcn aria 版)。本仓库主题固定暗色(index.html class="dark"),
 * 不接 next-themes:theme 直接取 "dark"。颜色经 --popover/--border 语义变量
 * 跟随主题(见 globals.css 的 shadcn 映射)。
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon data-icon />
        ),
        info: (
          <InfoIcon data-icon />
        ),
        warning: (
          <TriangleAlertIcon data-icon />
        ),
        error: (
          <OctagonXIcon data-icon />
        ),
        loading: (
          <Loader2Icon data-icon className="animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }