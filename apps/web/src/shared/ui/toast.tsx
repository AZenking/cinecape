import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';

/**
 * 全局轻反馈 Toast(006 ui-components 契约:轻反馈 Toast)——
 * shadcn aria 版的 toast 走 Sonner:命令式 `toast.success/error/warning/info`
 * 入全局队列,由应用根部唯一挂载的 `AppToastRegion`(Toaster)渲染。
 * 对外契约:useAppToast 返回
 * { success(msg), error(msg), warning(msg, opts?), info(msg) },返回 string id
 * (可经 sonner `toast.dismiss(id)` 手动关闭)。
 *
 * ⚠️ 挂载要求:`AppToastRegion` 必须在应用根部挂载一次
 * (apps/web/src/app/providers.tsx 的 AppProviders)。未挂载时命令式调用
 * 不报错,但页面上不会出现任何 Toast(队列无消费者)。
 */

/**
 * Toast 区域(应用根部挂载一次)——
 * placement 固定「底部居中」(Sonner position="bottom-center";媒体界面底部
 * 有播放条等控件时依然最不遮挡视线)。
 * `data-testid="app-toast-region"`:测试统一经该区域断言 toast 文案。
 */
export function AppToastRegion(): ReactNode {
  return (
    <div data-testid="app-toast-region">
      <Toaster position="bottom-center" />
    </div>
  );
}

/** useAppToast 返回的最小面:轻反馈语义 + 冲突类警示(不暴露队列管理细节) */
export interface AppToastWarningOptions {
  /** 次行说明文案(如服务端现值摘要) */
  description?: ReactNode;
  /** 单一动作按钮文案(如「读取现值并放弃我的编辑」);缺省无动作 */
  actionLabel?: string;
  /** 动作按钮回调 */
  onAction?: () => void;
}

/** useAppToast 返回的最小面:仅轻反馈语义,不暴露队列管理细节 */
export interface AppToast {
  /** 成功反馈(语义 success 变体) */
  success: (message: string) => string;
  /** 失败反馈(语义 error 变体) */
  error: (message: string) => string;
  /** 警示反馈(语义 warning 变体;可携带次行说明与单一动作按钮) */
  warning: (message: string, options?: AppToastWarningOptions) => string;
  /** 中性信息反馈(语义 info 变体) */
  info: (message: string) => string;
}

/**
 * 轻反馈 hook——`{ success(msg), error(msg), warning(msg, opts?), info(msg) }`,
 * 底层为 Sonner 命令式 `toast.success/error/warning/info`(入全局队列,由
 * AppToastRegion 渲染)。返回值经 useMemo 保持引用稳定,可直接作为 effect 依赖;
 * 返回 string 为该条 Toast 的 id(可用于 toast.dismiss(id) 手动关闭)。
 * 适用场景:保存成功、复制成功等操作结果轻提示;数据加载失败仍走
 * RetryableAlert(错误态可重试,不只靠转瞬即逝的 Toast)。
 */
export function useAppToast(): AppToast {
  return useMemo<AppToast>(
    () => ({
      success: (message) => String(toast.success(message)),
      error: (message) => String(toast.error(message)),
      warning: (message, options) => {
        if (options === undefined) {
          return String(toast.warning(message));
        }
        return String(
          toast.warning(message, {
            ...(options.description !== undefined ? { description: options.description } : {}),
            ...(options.actionLabel !== undefined
              ? {
                  action: {
                    label: options.actionLabel,
                    onClick: () => options.onAction?.(),
                  },
                }
              : {}),
          }),
        );
      },
      info: (message) => String(toast.info(message)),
    }),
    [],
  );
}
