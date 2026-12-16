import { Empty } from '@/components/ui/empty';
import type { ReactNode } from 'react';

/**
 * 成功空结果两态(006 ui-components 契约:空态统一 EmptyState;FR-004)——
 * 「暂无内容」= 目录确无可用内容(未筛选);「无匹配结果」= 有搜索/筛选但零命中。
 * 两文案严格区分,不把故障显示成空目录(错误走 RetryableAlert)。
 * 空态容器为 shadcn `Empty`(单容器组件,内容自组排版);
 * 颜色仅用语义 token 工具类(text-foreground/text-muted)。
 */
export function EmptyCatalogState(): ReactNode {
  return (
    <Empty className="py-12 text-center">
      <p className="text-base font-medium text-foreground">暂无内容</p>
      <p className="mt-1 text-sm text-muted">目录还没有可浏览的内容。</p>
    </Empty>
  );
}

export function NoMatchState(): ReactNode {
  return (
    <Empty className="py-12 text-center">
      <p className="text-base font-medium text-foreground">无匹配结果</p>
      <p className="mt-1 text-sm text-muted">没有符合当前搜索或筛选的内容,试试调整条件。</p>
    </Empty>
  );
}
