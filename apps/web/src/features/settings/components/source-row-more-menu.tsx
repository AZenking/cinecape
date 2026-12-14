import { useRef, useState, type ReactNode } from 'react';
import { Dropdown, Label } from '@heroui/react';
import { Ellipsis, FileCode2, Trash2 } from 'lucide-react';
import { ArchiveSourceDialog } from './archive-source-button';
import { SourceRawViewerModal } from './source-raw-viewer-button';

/**
 * 来源行「更多操作」菜单(A 级体验统一:直播源/节目单共用同一操作列布局)。
 * - 次要入口(原始数据)与破坏性入口(删除/归档)收拢进 HeroUI Dropdown,
 *   与主操作(立即同步)、启停开关分离,不再夹在排序箭头之间;
 * - 两个弹层挂载在 Dropdown **之外**(兄弟节点):菜单收起只卸载 Popover,
 *   不卸载已打开的原始数据 Modal / 归档 AlertDialog;
 * - 弹层本体复用 SourceRawViewerModal / ArchiveSourceDialog(与独立按钮同一实现)。
 */
export interface SourceRowMoreMenuProps {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly sourceVersion: number;
  readonly sourceKind: 'iptv' | 'epg';
}

export function SourceRowMoreMenu({
  sourceId,
  sourceName,
  sourceVersion,
  sourceKind,
}: SourceRowMoreMenuProps): ReactNode {
  const [rawOpen, setRawOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // P2#2:弹层关闭把焦点还给触发按钮(下一动画帧,仍挂在 DOM 才聚焦),
  // 避免键盘用户焦点掉到 document.body。
  const restoreTriggerFocus = (): void => {
    requestAnimationFrame(() => {
      const trigger = triggerRef.current;
      if (trigger !== null && trigger.isConnected) {
        trigger.focus();
      }
    });
  };
  const handleRawOpenChange = (open: boolean): void => {
    setRawOpen(open);
    if (!open) {
      restoreTriggerFocus();
    }
  };
  const handleArchiveOpenChange = (open: boolean): void => {
    setArchiveOpen(open);
    if (!open) {
      restoreTriggerFocus();
    }
  };

  return (
    <>
      <Dropdown>
        <Dropdown.Trigger
          ref={triggerRef}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-white/5 hover:text-foreground"
          aria-label={`更多操作 ${sourceName}`}
          data-testid={`source-more-${sourceId}`}
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </Dropdown.Trigger>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            aria-label={`${sourceName} 更多操作`}
            onAction={(key) => {
              if (key === 'raw') {
                setRawOpen(true);
              } else if (key === 'archive') {
                setArchiveOpen(true);
              }
            }}
          >
            <Dropdown.Item id="raw" textValue="原始数据" data-testid={`source-raw-open-${sourceId}`}>
              <FileCode2 className="size-4" aria-hidden="true" />
              <Label>原始数据</Label>
            </Dropdown.Item>
            <Dropdown.Item id="archive" textValue="删除" variant="danger" data-testid={`source-delete-${sourceId}`}>
              <Trash2 className="size-4" aria-hidden="true" />
              <Label>删除</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      {/* 弹层在 Dropdown 外常驻挂载:菜单收起不影响已打开的对话框 */}
      <SourceRawViewerModal
        sourceId={sourceId}
        sourceName={sourceName}
        sourceKind={sourceKind}
        isOpen={rawOpen}
        onOpenChange={handleRawOpenChange}
      />
      <ArchiveSourceDialog
        sourceId={sourceId}
        sourceName={sourceName}
        sourceVersion={sourceVersion}
        sourceKind={sourceKind}
        isOpen={archiveOpen}
        onOpenChange={handleArchiveOpenChange}
      />
    </>
  );
}