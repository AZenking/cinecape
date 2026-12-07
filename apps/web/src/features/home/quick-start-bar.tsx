import { useCallback, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@heroui/react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { usePlayAction } from '../playback/use-play-action';
import type { QuickStartEntry, QuickStartSnapshot } from '../../shared/query/phase1a-hooks';

/**
 * Phase 1A 首页快速启动栏(QuickStartBar):
 *
 * - 展示当前 Profile 固定的快捷入口(最多 8 项),可移除、前移、后移;
 * - 点击频道/媒体项直接调用 usePlayAction().play(...) 起播;
 * - 分类项跳转到 `/vod?type=category&categoryId=...` 筛选视图;
 * - 收藏和历史卡片提供固定入口;持久化由调用方经 PUT 完成;
 * - 409 冲突由调用方感知并重新拉取后回填。
 *
 * HeroUI v3 + DESIGN.md 语义 token;无裸色值。
 */
export interface QuickStartBarProps {
  readonly snapshot: QuickStartSnapshot;
  readonly onReorder: (entries: QuickStartEntry[]) => void;
  readonly onRemove: (index: number) => void;
  readonly disabled?: boolean;
}

function entryIcon(type: QuickStartEntry['type']): ReactNode {
  if (type === 'channel') return <span className="text-sm">📺</span>;
  if (type === 'media') return <span className="text-sm">🎬</span>;
  return <span className="text-sm">📂</span>;
}

export function QuickStartBar({
  snapshot,
  onReorder,
  onRemove,
  disabled = false,
}: QuickStartBarProps): ReactNode {
  const { play } = usePlayAction();
  const navigate = useNavigate();
  const entries = snapshot.entries;

  const moveUp = useCallback(
    (index: number) => {
      if (index <= 0) return;
      const next = [...entries];
      const tmp = next[index - 1]!;
      next[index - 1] = next[index]!;
      next[index] = tmp;
      onReorder(next);
    },
    [entries, onReorder],
  );

  const moveDown = useCallback(
    (index: number) => {
      if (index >= entries.length - 1) return;
      const next = [...entries];
      const tmp = next[index + 1]!;
      next[index + 1] = next[index]!;
      next[index] = tmp;
      onReorder(next);
    },
    [entries, onReorder],
  );

  return (
    <nav
      data-testid="quick-start-bar"
      aria-label="快速启动"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <span className="text-sm font-medium text-foreground shrink-0">快速启动</span>
      {entries.length === 0 ? (
        <span className="text-sm text-muted">可从下方卡片固定常用内容。</span>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        {entries.map((entry, index) => (
          <div
            key={`${entry.type}:${entry.id}`}
            data-testid="quick-start-item"
            className="flex items-center gap-1 rounded-md bg-surface-secondary px-2 py-1"
          >
            {entryIcon(entry.type)}
            <Button
              size="sm"
              variant="ghost"
              className="h-auto min-w-0 px-1 py-0 text-sm"
              aria-label={`${entry.type === 'category' ? '查看分类' : '播放'} ${entry.label}`}
              isDisabled={disabled}
              onPress={() => {
                if (entry.type === 'category') {
                  // 跳转分类筛选视图
                  void navigate(`/vod?type=category&categoryId=${encodeURIComponent(entry.id)}`);
                  return;
                }
                play({
                  mediaId: entry.id,
                  title: entry.label,
                  startMode: 'beginning',
                });
              }}
            >
              {entry.label}
            </Button>
            {!disabled ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  className="h-5 w-5"
                  aria-label={`${entry.label} 前移`}
                  isDisabled={index === 0}
                  onPress={() => moveUp(index)}
                >
                  <ChevronLeft size={12} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  className="h-5 w-5"
                  aria-label={`${entry.label} 后移`}
                  isDisabled={index === entries.length - 1}
                  onPress={() => moveDown(index)}
                >
                  <ChevronRight size={12} />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  isIconOnly
                  className="h-5 w-5 text-muted"
                  aria-label={`移除 ${entry.label}`}
                  onPress={() => onRemove(index)}
                >
                  <X size={12} />
                </Button>
              </>
            ) : null}
          </div>
        ))}
      </div>
    </nav>
  );
}