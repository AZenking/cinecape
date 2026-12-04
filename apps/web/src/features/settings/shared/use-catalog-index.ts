/**
 * useCatalogIndex —— 按 id 集合分批回填管理目录候选(内容策略名单卡片用)。
 *
 * - 走 POST /settings/catalog/candidates/query 的 `ids` 精确筛选;批次 100(服务端
 *   pageSize 上限),并发取回后合并为 id → CandidateDto 映射;
 * - 保留输入 id 的清单顺序由调用方决定;本 hook 只负责解析,不排序;
 * - 失败静默降级:返回空映射,调用方按 ID/占位展示并允许移除(不阻塞编辑);
 * - 依赖以 id 列表的稳定字符串表达,避免数组字面量导致的重复请求。
 */
import { useEffect, useState } from 'react';
import { settingsApi, type CandidateDto } from './settings-api';

const BATCH_SIZE = 100;

export interface CatalogIndex {
  /** 已解析候选(id → DTO);未解析的 id 不在映射中 */
  readonly byId: ReadonlyMap<string, CandidateDto>;
  readonly isLoading: boolean;
}

function idsKeyOf(ids: readonly string[]): string {
  return [...new Set(ids)].join('\u0000');
}

export function useCatalogIndex(ids: readonly string[], enabled = true): CatalogIndex {
  const key = idsKeyOf(ids);
  const [byId, setById] = useState<ReadonlyMap<string, CandidateDto>>(new Map());
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!enabled || key === '') {
      setById(new Map());
      setIsLoading(false);
      return undefined;
    }
    const unique = key.split('\u0000');
    const batches: string[][] = [];
    for (let start = 0; start < unique.length; start += BATCH_SIZE) {
      batches.push(unique.slice(start, start + BATCH_SIZE));
    }
    let active = true;
    setIsLoading(true);
    void Promise.all(
      batches.map((batch) =>
        settingsApi.queryCandidates({
          ids: batch,
          visibility: 'all',
          page: 1,
          pageSize: Math.min(BATCH_SIZE, batch.length),
        }),
      ),
    )
      .then((pages) => {
        if (!active) {
          return;
        }
        const next = new Map<string, CandidateDto>();
        for (const page of pages) {
          for (const item of page.items) {
            next.set(item.id, item);
          }
        }
        setById(next);
      })
      .catch(() => {
        // 解析失败:按占位降级(不呈现错误面,不阻塞名单编辑)
        if (active) {
          setById(new Map());
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [key, enabled]);

  return { byId, isLoading };
}