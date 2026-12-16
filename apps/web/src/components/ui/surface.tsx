import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from 'cn';

/**
 * Surface —— 纯容器面(shadcn 无对应物;Card 是结构化卡片,不等价),
 * variant 决定背景/文字 token;语义取迁移前视觉基线(HeroUI surface.css)。
 */
const surfaceVariants = cva('relative text-foreground', {
  variants: {
    variant: {
      default: 'bg-surface text-surface-foreground',
      transparent: 'bg-transparent',
      secondary: 'bg-surface-secondary text-surface-secondary-foreground',
      tertiary: 'bg-surface-tertiary text-surface-tertiary-foreground',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

function Surface({
  className,
  variant,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof surfaceVariants>) {
  return (
    <div
      data-slot="surface"
      className={cn(surfaceVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Surface, surfaceVariants };