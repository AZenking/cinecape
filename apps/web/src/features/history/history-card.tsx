import { type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@heroui/react';
import type { HistoryItem } from './history-api';
import { formatHistoryPosition, formatLastViewedAt, RESUME_CONFIDENCE_LABELS, RESUME_REASON_LABELS } from './history-api';
import { usePlayAction } from '../playback/use-play-action';

/**
 * 历史卡(Phase 1B 一键续播):
 *
 * - 卡片主区域点击→ 直接调用 play() 发起一键续播(canResume 时走 resume,否则走 beginning);
 * - 标题链接保留为次级入口(跳转 /media/:id 详情页);
 * - 不可用项标注不可用,不提供播放入口;
 * - 010 扩展(字段可选):分集标签/完成/原因/置信度徽标(文字承载,不只靠颜色)。
 */

export interface HistoryCardProps {
  readonly item: HistoryItem;
  /** 快捷播放入口(默认开启) */
  readonly showPlayActions?: boolean;
}

export function HistoryCard({ item, showPlayActions = true }: HistoryCardProps): ReactNode {
  const { play } = usePlayAction();
  const navigate = useNavigate();
  const detailPath = `/media/${encodeURIComponent(item.media.id)}`;
  const unavailable = item.media.availability !== 'available';
  const episodeLabel =
    item.lineLabel !== null && item.lineLabel !== undefined && item.lineLabel !== ''
      ? item.episodeLabel !== null && item.episodeLabel !== undefined && item.episodeLabel !== ''
        ? `${item.lineLabel} · ${item.episodeLabel}`
        : item.lineLabel
      : null;
  const reasonLabel = item.resumeReason != null ? RESUME_REASON_LABELS[item.resumeReason] : null;
  const confidenceLabel =
    item.resumeConfidence !== undefined && item.resumeConfidence !== 'none'
      ? RESUME_CONFIDENCE_LABELS[item.resumeConfidence]
      : null;

  const startMode = item.canResume ? 'resume' as const : 'beginning' as const;
  const actionLabel = item.canResume ? '继续观看' : '从头播放';

  return (
    <article
      data-testid="history-card"
      aria-label={`观看历史:${item.media.title}`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      {/* 海报占位:点按海报 → 一键续播 */}
      <button
        type="button"
        data-testid="history-card-play"
        className="flex aspect-video w-full items-center justify-center rounded bg-surface-secondary text-xs text-muted transition-colors hover:bg-surface-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        aria-label={`${actionLabel} ${item.media.title}`}
        disabled={unavailable || !showPlayActions}
        onClick={() => {
          if (unavailable || !showPlayActions) return;
          play({ mediaId: item.media.id, title: item.media.title, startMode });
        }}
      >
        {unavailable ? '不可用' : actionLabel}
      </button>
      <div className="flex items-center justify-between gap-2">
        <Link
          to={detailPath}
          data-testid="history-card-detail-link"
          className="truncate text-sm font-medium text-foreground underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {item.media.title}
        </Link>
        {!unavailable && showPlayActions ? (
          <Button
            size="sm"
            variant="ghost"
            data-testid="history-card-detail-btn"
            aria-label={`查看 ${item.media.title} 详情`}
            onPress={() => void navigate(detailPath)}
          >
            详情
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted">
        最近观看:{formatLastViewedAt(item.lastViewedAt)} · 位置:{formatHistoryPosition(item)}
      </p>
      {episodeLabel !== null || item.completed === true || reasonLabel !== null || confidenceLabel !== null ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted" data-testid="history-card-summary">
          {episodeLabel !== null ? <span>{episodeLabel}</span> : null}
          {item.completed === true ? (
            <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-foreground">已看完</span>
          ) : null}
          {reasonLabel !== null ? (
            <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-foreground">{reasonLabel}</span>
          ) : null}
          {confidenceLabel !== null ? (
            <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-foreground">{confidenceLabel}</span>
          ) : null}
        </p>
      ) : null}
      {unavailable ? <p className="text-sm text-muted">该内容当前不可用,无法播放。</p> : null}
    </article>
  );
}