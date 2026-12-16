import { Alert, AlertContent, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { ReactNode } from 'react';

/**
 * 可重试错误提示(006 ui-components 契约:错误态 = Alert + 重试封装)——
 * shadcn `Alert`(aria 版,本仓库定制:Content/Title/Description 结构,
 * variant 语义 default/accent/success/warning/destructive)。外层 role="alert" +
 * 标题/描述文字 + 显式重试按钮:错误不只靠颜色区分;variant="destructive"
 * 仅作视觉加强。交互一律 onPress(RAC 契约)。
 * 错误文案由调用方传入、面向观看者,不含内部细节/源信息(后续错误文案统一经
 * shared/query/error.ts 供给,本组件不依赖 shared/query)。
 */
export function RetryableAlert({
  title,
  description,
  onRetry,
  retryLabel = '重试',
}: {
  title: string;
  description?: string;
  onRetry: () => void;
  retryLabel?: string;
}): ReactNode {
  return (
    <div role="alert" className="py-2">
      <Alert variant="destructive" className="w-full">
        <AlertContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <AlertTitle>{title}</AlertTitle>
            {description ? <AlertDescription>{description}</AlertDescription> : null}
          </div>
          <Button size="sm" variant="outline" onPress={onRetry}>
            {retryLabel}
          </Button>
        </AlertContent>
      </Alert>
    </div>
  );
}
