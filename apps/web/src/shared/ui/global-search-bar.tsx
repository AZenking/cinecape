/**
 * GlobalSearchBar — 顶栏全局统一搜索(Phase 2B)。
 *
 * 输入框 + 弹出分组结果面板;键盘 Esc 关闭;外部点击关闭。
 * 防抖 300ms 后并行查询三路公共接口:本地媒体库/在线 VOD/直播频道。
 * 任一分组请求失败或超时不影响其余分组展示。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { SearchField, Skeleton } from '@heroui/react';
import { useGlobalSearch } from '../query/phase2a-hooks';

/* ------------------------------------------------------------------ */
/* 防抖 hook                                                           */
/* ------------------------------------------------------------------ */

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/* ------------------------------------------------------------------ */
/* 组件                                                                */
/* ------------------------------------------------------------------ */

export function GlobalSearchBar(): ReactNode {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const debouncedQuery = useDebouncedValue(query, 300);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useGlobalSearch(debouncedQuery);
  const hasQuery = debouncedQuery.trim().length > 0;

  // 外部点击关闭
  useEffect(() => {
    function handleClickOutside(event: MouseEvent): void {
      if (containerRef.current !== null && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 键盘 Esc 关闭
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setIsOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const onFocus = useCallback(() => {
    if (query.trim().length > 0) {
      setIsOpen(true);
    }
  }, [query]);

  const navigateTo = useCallback(
    (path: string) => {
      setIsOpen(false);
      setQuery('');
      void navigate(path);
    },
    [navigate],
  );

  const totalItems = results.catalog.items.length + results.vod.items.length + results.live.items.length;
  const hasAnyError = results.catalog.error !== null || results.vod.error !== null || results.live.error !== null;

  return (
    <div ref={containerRef} className="relative">
      {/* 搜索输入 */}
      <div className="flex items-center">
        <SearchField
          className="w-48 transition-all focus-within:w-64 lg:w-56 lg:focus-within:w-72"
          value={query}
          onChange={(v: string) => {
            setQuery(v);
            if (v.trim().length > 0) {
              setIsOpen(true);
            } else {
              setIsOpen(false);
            }
          }}
          aria-label="全局搜索"
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              ref={inputRef}
              placeholder="搜索影片、剧集、频道…"
              onFocus={onFocus}
              autoComplete="off"
            />
          </SearchField.Group>
        </SearchField>
      </div>

      {/* 结果面板 */}
      {isOpen && hasQuery ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border/50 bg-background/95 shadow-xl shadow-black/40 backdrop-blur-xl lg:w-96">
          {/* 标题栏 */}
          {hasAnyError ? (
            <div role="status" className="border-b border-border/40 px-4 py-2 text-2xs text-muted">
              部分结果可用
              {results.isSearching ? ' — 搜索中…' : ''}
            </div>
          ) : results.isSearching ? (
            <div className="px-4 py-3">
              <Skeleton className="h-3 w-24 rounded" />
            </div>
          ) : totalItems === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-muted">
              未找到匹配内容
            </div>
          ) : null}

          {/* 本地媒体库 */}
          {results.catalog.items.length > 0 ? (
            <ResultGroup
              label="本地媒体库"
              error={results.catalog.error}
              items={results.catalog.items.map((item) => ({
                key: item.id,
                label: item.title,
                subtitle: item.type,
                onClick: () => navigateTo(`/media/${encodeURIComponent(item.id)}`),
              }))}
            />
          ) : null}

          {/* 在线 VOD */}
          {results.vod.items.length > 0 ? (
            <ResultGroup
              label="在线点播"
              error={results.vod.error}
              items={results.vod.items.map((item) => ({
                key: item.titleRef,
                label: item.title,
                subtitle: item.year ?? '',
                onClick: () => navigateTo(`/vod/titles/${encodeURIComponent(item.titleRef)}`),
              }))}
            />
          ) : null}

          {/* 直播频道 */}
          {results.live.items.length > 0 ? (
            <ResultGroup
              label="直播频道"
              error={results.live.error}
              items={results.live.items.map((item) => ({
                key: item.media.id,
                label: item.media.title,
                subtitle: item.groupLabel,
                onClick: () => navigateTo(`/live/watch/${encodeURIComponent(item.media.id)}`),
              }))}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 分组内部组件                                                        */
/* ------------------------------------------------------------------ */

interface ResultItem {
  readonly key: string;
  readonly label: string;
  readonly subtitle: string;
  readonly onClick: () => void;
}

function ResultGroup({
  label,
  error,
  items,
}: {
  label: string;
  error: string | null;
  items: readonly ResultItem[];
}): ReactNode {
  return (
    <div className="border-t border-border/30 first:border-t-0">
      <div className="flex items-center gap-2 px-4 py-2">
        <span className="text-2xs font-semibold uppercase tracking-wider text-muted">{label}</span>
        {error !== null ? (
          <span className="text-2xs text-danger" title={error}>
            查询失败
          </span>
        ) : null}
      </div>
      <div className="pb-1">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-white/5 focus:bg-white/5 focus:outline-none"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-foreground">{item.label}</div>
              {item.subtitle ? (
                <div className="truncate text-2xs text-muted">{item.subtitle}</div>
              ) : null}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
