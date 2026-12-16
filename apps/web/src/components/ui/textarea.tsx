"use client"

import * as React from "react"
import { cn } from "cn"
import {
  composeRenderProps,
  TextArea as TextareaPrimitive,
} from "react-aria-components"

function Textarea({
  className,
  ...props
}: React.ComponentProps<typeof TextareaPrimitive>) {
  return (
    <TextareaPrimitive
      data-slot="textarea"
      className={composeRenderProps(className, (className) =>
        cn(
          "flex field-sizing-content min-h-16 w-full rounded-field border border-input bg-field px-3 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground hover:not-focus:not-focus-visible:bg-field-hover hover:not-focus:not-focus-visible:border-field-border-hover focus:bg-field-focus focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-field/80 disabled:opacity-50 aria-invalid:border-destructive/50 aria-invalid:ring-3 aria-invalid:ring-destructive/40 sm:text-sm",
          className
        )
      )}
      {...props}
    />
  )
}

export { Textarea }
