/**
 * CatalogPickerModal —— 内容策略名单用的管理目录选择器(搜索 + 分页 + 多选)。
 *
 * - 数据源:POST /settings/catalog/candidates/query(owner 管线、限本家庭、免当次密码);
 *   查询词按键/按钮应用,翻页沿用已应用词;每个请求带自增序号,晚到响应不覆盖新结果;
 * - 多选跨页保留(Set 持有 id);已存在名单里的条目在确认时由调用方去重,
 *   这里不隐藏它们(便于确认「已在名单」);
 * - 仅返回 id 列表,不产生任何写入;确认前零写请求。
 *
 * HeroUI:Modal(约束 5)、SearchField、ListBox selectionMode="multiple"(键盘多选)、
 * Pagination、Chip。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, ListBox, Modal, Pagination, SearchField } from '@heroui/react';
import { LoadingSpinner, RetryableAlert } from '../../../shared/ui';
import { formatApiError } from '../../../shared/query/error';
import { settingsApi, type CandidateDto } from '../shared/settings-api';

type PickerMediaType = 'channel' | 'movie' | 'series' | 'episode' | 'video';

const TYPE_LABEL: Record<PickerMediaType, string> = {
  channel: '频道',
  movie: '电影',
  series: '电视剧',
  episode: '单集',
  video: '视频',
};

export interface CatalogPickerModalProps {
  readonly open: boolean;
  readonly title: string;
  /** 限定媒体类型;缺省 = 全部类型(禁止名单管理用) */
  readonly type?: PickerMediaType;
  readonly onClose: () => void;
  /** 确认后把选中 id(按服务端顺序)交给调用方;调用方负责去重合并进草稿 */
  readonly onConfirm: (ids: string[]) => void;
  readonly pageSize?: number;
}

export function CatalogPickerModal({
  open,
  title,
  type,
  onClose,
  onConfirm,
  pageSize = 10,
}: CatalogPickerModalProps): ReactNode {
  const [searchDraft, setSearchDraft] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<CandidateDto[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** 重试计数:仅用于让查询 effect 重新执行(不改变查询语义) */
  const [reloadEpoch, setReloadEpoch] = useState(0);
  const seqRef = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // 打开即重置为一次全新的选择任务(不复用上一次残留)
  useEffect(() => {
    if (!open) {
      return;
    }
    setSearchDraft('');
    setAppliedQ('');
    setPage(1);
    setSelected(new Set());
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setIsLoading(true);
    setError(null);
    void settingsApi
      .queryCandidates({
        ...(appliedQ.trim() === '' ? {} : { q: appliedQ.trim() }),
        ...(type === undefined ? {} : { type }),
        visibility: 'all',
        page,
        pageSize,
      })
      .then((pageData) => {
        if (seqRef.current !== seq) {
          return; // 晚到响应:丢弃,不覆盖新结果
        }
        setItems(pageData.items);
        setTotal(pageData.total);
        // 越界页(数据收缩)钳制到最后一个有效页
        if (pageData.total > 0 && page > Math.max(1, Math.ceil(pageData.total / pageSize))) {
          setPage(Math.max(1, Math.ceil(pageData.total / pageSize)));
        }
      })
      .catch((cause: unknown) => {
        if (seqRef.current !== seq) {
          return;
        }
        setError(cause);
        setItems([]);
        setTotal(0);
      })
      .finally(() => {
        if (seqRef.current === seq) {
          setIsLoading(false);
        }
      });
    return undefined;
  }, [open, appliedQ, type, page, pageSize, reloadEpoch]);

  const applySearch = (): void => {
    setAppliedQ(searchDraft);
    setPage(1);
  };

  const confirm = (): void => {
    const ids = items.filter((item) => selected.has(item.id)).map((item) => item.id);
    // 跨页选择:当前页内按服务端顺序,其他页的 id 保持选择顺序追加
    const others = [...selected].filter((id) => !items.some((item) => item.id === id));
    onConfirm([...ids, ...others]);
  };

  return (
    <Modal.Root
      isOpen={open}
      onOpenChange={(next: boolean) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <Modal.Backdrop>
        <Modal.Container placement="center" size="lg">
          <Modal.Dialog aria-label={title} data-testid="catalog-picker-modal">
            <Modal.Header>
              <Modal.Heading className="text-base font-semibold">{title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <SearchField
                  className="min-w-0 flex-1 basis-56"
                  value={searchDraft}
                  onChange={setSearchDraft}
                  onSubmit={applySearch}
                  aria-label="搜索媒体"
                >
                  <SearchField.Group className="h-9">
                    <SearchField.Input
                      placeholder="输入名称搜索…"
                      data-testid="catalog-picker-search"
                      onKeyDown={(event: React.KeyboardEvent) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          applySearch();
                        }
                      }}
                    />
                    <SearchField.ClearButton
                      aria-label="清空搜索"
                      onPress={() => {
                        setSearchDraft('');
                        setAppliedQ('');
                        setPage(1);
                      }}
                    />
                  </SearchField.Group>
                </SearchField>
                <Button variant="secondary" size="sm" onPress={applySearch} isDisabled={isLoading} data-testid="catalog-picker-query">
                  查询
                </Button>
              </div>

              {isLoading ? <LoadingSpinner label="正在读取目录…" /> : null}
              {error !== null ? (
                <RetryableAlert
                  title="目录读取失败"
                  description={formatApiError(error)}
                  onRetry={() => {
                    setReloadEpoch((epoch) => epoch + 1);
                  }}
                />
              ) : null}
              {!isLoading && error === null ? (
                items.length === 0 ? (
                  <p className="px-1 py-8 text-center text-sm text-muted">没有匹配的媒体</p>
                ) : (
                  <ListBox
                    aria-label={title}
                    selectionMode="multiple"
                    selectedKeys={selected}
                    onSelectionChange={(keys) => {
                      setSelected(new Set([...keys].map((key) => String(key))));
                    }}
                    className="max-h-[46vh] overflow-y-auto"
                  >
                    {items.map((item) => (
                      <ListBox.Item
                        key={item.id}
                        id={item.id}
                        textValue={item.title}
                        data-testid={`catalog-picker-item-${item.id}`}
                      >
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm text-foreground">{item.title}</span>
                          <span className="text-xs text-muted">
                            {TYPE_LABEL[item.type]}
                            {item.available ? '' : ' · 不可用'}
                            {item.visible === false ? ' · 前台隐藏' : ''}
                          </span>
                        </div>
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                )
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted">
                  已选 {selected.size} 项 · 共 {total} 条
                </span>
                <Pagination.Root aria-label="目录分页" size="sm">
                  <Pagination.Content>
                    <Pagination.Item>
                      <Pagination.Previous isDisabled={page <= 1 || isLoading} onPress={() => setPage((p) => Math.max(1, p - 1))}>
                        上一页
                      </Pagination.Previous>
                    </Pagination.Item>
                    <Pagination.Item>
                      <span className="px-2 text-xs text-muted">
                        {page} / {totalPages}
                      </span>
                    </Pagination.Item>
                    <Pagination.Item>
                      <Pagination.Next
                        isDisabled={page >= totalPages || isLoading}
                        onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        下一页
                      </Pagination.Next>
                    </Pagination.Item>
                  </Pagination.Content>
                </Pagination.Root>
              </div>
            </Modal.Body>
            <Modal.Footer className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onPress={onClose}>
                取消
              </Button>
              <Button
                variant="primary"
                size="sm"
                isDisabled={selected.size === 0}
                onPress={confirm}
                data-testid="catalog-picker-confirm"
              >
                添加所选
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal.Root>
  );
}