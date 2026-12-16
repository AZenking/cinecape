import { Spinner } from '@/components/ui/spinner';
import type { ReactNode } from 'react';

/**
 * 加载中提示(006 ui-components 契约:加载态统一 Skeleton/Spinner)——
 * 基于 shadcn `Spinner`(aria 版,Lucide Loader2 + animate-spin)。
 * 外层 role="status" + 可读文字:加载状态可被读屏感知,不仅靠图形;
 * Spinner 本体 aria-hidden(装饰)。尺寸/颜色取迁移前基线(sm+accent):
 * size-4 + text-accent。供 home/catalog/settings 等公共区复用,不另建加载组件。
 */
export function LoadingSpinner({ label = '加载中…' }: { label?: string }): ReactNode {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 py-10 text-sm text-muted"
    >
      <Spinner className="size-4 text-accent" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
