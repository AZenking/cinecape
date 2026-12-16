import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react';

/**
 * Alert(shadcn aria 版,按本仓库视觉基线定制)。
 * 结构:指示图标 + Content(Title/Description),表面取 --surface、
 * 标题色取各状态 *-soft-foreground(视觉基线出处:迁移前 HeroUI alert.css)。
 * 组件自身不带 role,由调用方按语义显式传 role="alert"/"status"。
 */
const alertVariants = cva(
  'group/alert relative flex w-full items-start gap-4 rounded-3xl bg-surface px-4 py-3 text-left text-sm shadow-surface',
  {
    variants: {
      variant: {
        default: '',
        accent: '',
        success: '',
        warning: '',
        destructive: '',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

const ALERT_INDICATOR_ICONS = {
  default: InfoIcon,
  accent: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  destructive: CircleAlertIcon,
} as const;

const ALERT_INDICATOR_CLASS = {
  default: 'text-foreground',
  accent: 'text-accent-soft-foreground',
  success: 'text-success-soft-foreground',
  warning: 'text-warning-soft-foreground',
  destructive: 'text-danger-soft-foreground',
} as const;


type AlertVariant = NonNullable<VariantProps<typeof alertVariants>['variant']>;

function Alert({
  className,
  variant = 'default',
  children,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  const resolved: AlertVariant = variant ?? 'default';
  const Icon = ALERT_INDICATOR_ICONS[resolved];
  return (
    <div
      data-slot="alert"
      data-variant={resolved}
      className={cn(alertVariants({ variant: resolved }), className)}
      {...props}
    >
      <span
        data-slot="alert-indicator"
        aria-hidden="true"
        className={cn('flex items-center justify-center p-1', ALERT_INDICATOR_CLASS[resolved])}
      >
        <Icon className="size-4" />
      </span>
      {children}
    </div>
  );
}

function AlertContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-content"
      className={cn('flex h-full grow flex-col items-start', className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        'text-sm leading-6 font-medium',
        'group-data-[variant=default]/alert:text-foreground',
        'group-data-[variant=accent]/alert:text-accent-soft-foreground',
        'group-data-[variant=success]/alert:text-success-soft-foreground',
        'group-data-[variant=warning]/alert:text-warning-soft-foreground',
        'group-data-[variant=destructive]/alert:text-danger-soft-foreground',
        className,
      )}
      {...props}
    />
  );
}

function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn('text-sm text-muted', className)}
      {...props}
    />
  );
}

function AlertAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-action"
      className={cn('ml-auto flex shrink-0 items-center', className)}
      {...props}
    />
  );
}

export { Alert, AlertContent, AlertTitle, AlertDescription, AlertAction, alertVariants };