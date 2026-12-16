import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import {
  Button as ButtonPrimitive,
  Link as LinkPrimitive,
  type ButtonProps as ButtonPrimitiveProps,
  type LinkProps as LinkPrimitiveProps,
} from 'react-aria-components';

/**
 * Button(shadcn aria 版,按本仓库视觉基线定制)。
 * 几何/颜色取迁移前基线计算值(HeroUI button.css):胶囊圆角、h-10/md:h-9(sm h-9/md:h-8)、
 * 按压缩放、focus 环取 --focus(a11y.css 的 outline 基线仍全局兜底)。
 * isDisabled/isPending/onPress 为 RAC 原生属性,直接透传。
 */
const buttonVariants = cva(
  'relative isolate inline-flex w-fit shrink-0 origin-center cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-3xl px-4 text-sm font-medium outline-none select-none transition-[transform,background-color,box-shadow] duration-100 active:scale-[0.97] data-[pressed=true]:scale-[0.97] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-[var(--disabled-opacity)] data-[disabled=true]:pointer-events-none data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-[var(--disabled-opacity)] data-[pending=true]:pointer-events-none focus-visible:ring-2 focus-visible:ring-focus data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-focus [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-accent-foreground hover:bg-accent-hover data-[hovered=true]:bg-accent-hover',
        secondary:
          'bg-default text-accent-soft-foreground hover:bg-default-hover data-[hovered=true]:bg-default-hover',
        outline:
          'border border-border bg-transparent text-default-foreground hover:bg-default/60 data-[hovered=true]:bg-default/60',
        ghost:
          'bg-transparent text-default-foreground hover:bg-default data-[hovered=true]:bg-default',
        destructive:
          'bg-danger text-danger-foreground hover:bg-danger-hover data-[hovered=true]:bg-danger-hover',
        link: 'text-link underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 md:h-9',
        sm: 'h-9 px-3 md:h-8 active:scale-[0.98] data-[pressed=true]:scale-[0.98]',
        lg: 'h-11 text-base md:h-10 active:scale-[0.96] data-[pressed=true]:scale-[0.96]',
        icon: 'size-10 p-0 md:size-9',
        'icon-sm': 'size-9 p-0 md:size-8',
        'icon-lg': 'size-11 p-0 md:size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function resolveButtonClassName({
  variant,
  size,
  className,
}: Pick<VariantProps<typeof buttonVariants>, 'variant' | 'size'> & {
  className?: string;
}): string {
  const classes = buttonVariants({ variant, size });
  // 迁移前 HeroUI 的 md:h-* 位于组件层,调用方 utilities 层高度类可覆盖;
  // shadcn 全在 utilities 层,md:h-* 会压过调用方的 h-*。调用方显式给高度时
  // 去掉 size 的 md 高度档,让 h-* 经 cn 合并生效。
  const callerHasHeight = /(?:^|\s)(?:[\w-]+:)*h-\S+/.test(className ?? '');
  const callerHasSize = /(?:^|\s)(?:[\w-]+:)*size-\S+/.test(className ?? '');
  const callerHasSrOnly = /(?:^|\s)sr-only(?:\s|$)/.test(className ?? '');
  let resolved = classes;
  if (callerHasHeight) {
    resolved = resolved.replace(/\bmd:h-\S+/g, '');
  }
  if (callerHasSize) {
    resolved = resolved.replace(/\bmd:size-\S+/g, '');
  }
  if (callerHasSrOnly) {
    // sr-only 需保持 1px 绝对定位;shadcn 工具类同层会压过其 width/height/padding。
    resolved = resolved.replace(
      /\b(?:relative|w-fit|shrink-0|gap-\S+|px-\S+|h-\S+|md:h-\S+|rounded-\S+)\b/g,
      ''
    );
  }
  return cn(resolved, className);
}

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: Omit<ButtonPrimitiveProps, 'className'> &
  React.RefAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    className?: string;
  }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={resolveButtonClassName({ variant, size, className })}
      {...props}
    />
  );
}

function LinkButton({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: Omit<LinkPrimitiveProps, 'className'> &
  VariantProps<typeof buttonVariants> & {
    className?: string;
  }) {
  return (
    <LinkPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={resolveButtonClassName({ variant, size, className })}
      {...props}
    />
  );
}

export { Button, LinkButton, buttonVariants };