/**
 * 设置分区：使用 HeroUI v3 Card compound API 表达 Figma 中的 surface/card。
 * 行内容仍由页面负责语义与交互，组件只统一卡片的标题、内容和 footer 节奏。
 */
import type { ReactNode } from 'react';
import { Card } from '@heroui/react';

/**
 * 设置表单行几何(单一事实源)。标签列固定 14rem,控件列紧接着从同一个 x 起排,
 * 最大 22rem —— 控件不再被 justify-between 甩到卡片最右,行与行之间控件左边缘对齐。
 * 新增设置表单行请复用这两个常量,不要另写一套间距。
 */
export const SETTINGS_FORM_ROW_CLASS =
  'flex flex-col gap-2 sm:grid sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:items-start sm:gap-8';

/** 表单行内的控件宽度:列内在 22rem 处收住,窄屏吃满。 */
export const SETTINGS_CONTROL_CLASS = 'w-full sm:max-w-[22rem]';

export interface SettingsSectionProps {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}

export function SettingsSection({
  title,
  description,
  actions,
  children,
  footer,
}: SettingsSectionProps): ReactNode {
  return (
    <Card variant="default" className="w-full rounded-2xl border border-white/[0.06] p-0 shadow-none">
      <Card.Header className="flex flex-row items-start justify-between gap-4 px-5 pb-3 pt-5">
        <div className="flex min-w-0 flex-col gap-1">
          <Card.Title>{title}</Card.Title>
          {description ? <Card.Description>{description}</Card.Description> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </Card.Header>
      <Card.Content className="flex flex-col gap-6 px-5 pb-5 pt-1">{children}</Card.Content>
      {footer ? (
        <Card.Footer className="flex flex-col items-stretch gap-2 border-t border-white/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          {footer}
        </Card.Footer>
      ) : null}
    </Card>
  );
}
