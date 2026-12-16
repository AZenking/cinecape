import { useState, type ReactNode } from 'react';
import { CircleAlert, Trash2, X } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useAppMutation } from '../../../shared/query/hooks';
import { queryKeys } from '../../../shared/query/keys';
import { privateFetch } from '../../../shared/fetch';

/**
 * 来源归档按钮(021-source-governance):产品语义「删除」,实际为软删除。
 * - 归档后来源从列表隐藏、停止同步,已导入数据保留;治理页可恢复/永久清理;
 * - 确认弹层明确说明不是立即物理删除,避免误解;
 * - CAS expectedVersion 来自列表行;409 由 useAppMutation 统一 toast。
 *
 * A 级操作列统一:确认弹层抽为受控 ArchiveSourceDialog,独立按钮与
 * 「更多操作」菜单(SourceRowMoreMenu)共用同一实现;菜单场景下弹层
 * 挂载在 Dropdown 之外,菜单收起不卸载已打开的确认弹层。
 */
export interface ArchiveSourceButtonProps {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly sourceVersion: number;
  readonly sourceKind: 'iptv' | 'epg' | 'nas' | 'vod';
}

export interface ArchiveSourceDialogProps extends ArchiveSourceButtonProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/** 归档确认弹层(受控):语义与独立按钮时代逐字一致 */
export function ArchiveSourceDialog({
  sourceId,
  sourceName,
  sourceVersion,
  sourceKind,
  isOpen,
  onOpenChange,
}: ArchiveSourceDialogProps): ReactNode {
  const archive = useAppMutation({
    domain: 'settings',
    feedback: 'confirmed',
    successToast: `已归档「${sourceName}」，可在数据治理中恢复`,
    mutationFn: () =>
      privateFetch<void>(`/settings/sources/${sourceId}/archive`, {
        method: 'POST',
        body: { expectedVersion: sourceVersion },
      }),
    invalidate: [queryKeys.settings.sources(), queryKeys.settings.epg()],
  });

  // shadcn AlertDialog(role=alertdialog 内置):受控 isOpen,条件挂载保证关闭即卸载;
  // isKeyboardDismissDisabled:Esc 不关闭(基线交互语义,防误触丢失归档确认)。
  return isOpen ? (
    <AlertDialog
      isOpen
      onOpenChange={onOpenChange}
      isKeyboardDismissDisabled
      className="gap-3 sm:max-w-[440px]"
    >
      <Button
        slot="close"
        variant="ghost"
        size="icon-sm"
        aria-label="Close"
        className="absolute end-2 top-2"
      >
        <X aria-hidden="true" data-icon />
      </Button>
      <AlertDialogHeader className="flex flex-col items-start gap-3 text-left">
        <AlertDialogMedia className="rounded-full bg-danger-soft text-danger-soft-foreground">
          <CircleAlert aria-hidden="true" data-icon className="size-5" />
        </AlertDialogMedia>
        <AlertDialogTitle>删除「{sourceName}」？</AlertDialogTitle>
      </AlertDialogHeader>
      <p className="text-sm leading-relaxed text-muted">
        删除后该{sourceKind === 'epg' ? '节目单' : '直播'}源会立即停用并从列表隐藏，
        已导入的频道与节目数据会保留；可在「数据治理」中恢复，或按保留期永久清理。
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <Button slot="close" variant="secondary" className="text-foreground">
          取消
        </Button>
        <Button
          variant="destructive"
          isPending={archive.isPending}
          onPress={() => {
            void archive
              .mutateAsync()
              .then(() => {
                onOpenChange(false);
              })
              .catch(() => {
                // 失败经数据层 toast(409 SOURCE_BUSY 等);弹层保留可重试
              });
          }}
        >
          归档来源
        </Button>
      </div>
    </AlertDialog>
  ) : null;
}

/** 独立归档按钮(原入口不变):触发器 + 受控确认弹层 */
export function ArchiveSourceButton(props: ArchiveSourceButtonProps): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        className="text-muted hover:text-danger"
        aria-label={`删除 ${props.sourceName}`}
        data-testid={`source-delete-${props.sourceId}`}
        onPress={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" data-icon className="size-4" />
      </Button>
      <ArchiveSourceDialog {...props} isOpen={open} onOpenChange={setOpen} />
    </>
  );
}