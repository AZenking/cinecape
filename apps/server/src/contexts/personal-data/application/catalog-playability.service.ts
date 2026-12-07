/**
 * Phase 1A —— 列表级"可播/受限"批量策略接口(纯函数模块)。
 *
 * 契约来源:
 * - GET /api/me/catalog/playability?mediaIds=id1,id2,id3
 *   返回 { items: Array<{ mediaId, isPlayable, reason? }> }
 *   鉴权:必须有效 Session + activeProfileId
 *   参数:mediaIds 逗号分隔,去重,单次最多 100 个
 *
 * 实现:复用 policy context 的 evaluatePolicy / loadBatchCatalogContext,
 * reason 仅返回脱敏摘要码(policy_restricted/unavailable),不泄露策略细节。
 */
import { ProblemCode } from '@hmp/shared';
import { DomainError } from '@platform/http-common/domain-error';
import {
  loadBatchCatalogContext,
  type CatalogCandidateRow,
} from '@contexts/policy/application/policy.batch-context';
import {
  evaluatePolicy,
  type MediaPolicyFacts,
} from '@contexts/policy/domain/policy.rules';

/** 单条可播性结果 */
export interface PlayabilityItem {
  mediaId: string;
  isPlayable: boolean;
  reason?: string;
}

/** 批量可播性响应 */
export interface PlayabilityResult {
  items: PlayabilityItem[];
}

const MAX_MEDIA_IDS = 100;

/** 获取去重后的 mediaIds 集合 */
function parseMediaIds(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') {
    return [];
  }
  const ids = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

/** 对批量 mediaIds 产出可播性判定 */
export function getCatalogPlayability(
  sessionId: string,
  householdId: string,
  rawMediaIds: string | undefined,
): PlayabilityResult {
  const mediaIds = parseMediaIds(rawMediaIds);
  if (mediaIds.length === 0) {
    return { items: [] };
  }
  if (mediaIds.length > MAX_MEDIA_IDS) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, `最多 ${MAX_MEDIA_IDS} 个 mediaId`);
  }

  // 复用 policy batch context:校验会话/设备/activeProfile 与策略
  const ctx = loadBatchCatalogContext({ householdId, sessionId });

  const mediaIdSet = new Set(mediaIds);
  const candidateMap = new Map<string, CatalogCandidateRow>();
  for (const c of ctx.candidates) {
    if (mediaIdSet.has(c.id)) {
      candidateMap.set(c.id, c);
    }
  }

  const items: PlayabilityItem[] = mediaIds.map((mediaId) => {
    const candidate = candidateMap.get(mediaId);

    // 不在候选集中 = 不可用
    if (!candidate) {
      return { mediaId, isPlayable: false, reason: 'unavailable' };
    }

    // 不可用(家庭级)
    if (!candidate.available) {
      return { mediaId, isPlayable: false, reason: 'unavailable' };
    }

    // 策略判定
    const facts: MediaPolicyFacts = {
      householdId,
      mediaId: candidate.id,
      type: candidate.type,
      channelId: candidate.type === 'channel' ? candidate.id : null,
      contentLevel: candidate.contentLevel,
      householdEnabled: candidate.available,
    };
    const decision = evaluatePolicy(ctx.policy, ctx.profileType, facts);

    if (!decision.allowed) {
      return { mediaId, isPlayable: false, reason: 'policy_restricted' };
    }

    return { mediaId, isPlayable: true };
  });

  return { items };
}