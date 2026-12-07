/**
 * Phase 1A —— 首页快速启动栏 GET/PUT 应用用例(纯函数模块)。
 *
 * 契约来源:
 * - GET  /api/me/quick-start → 200 { entries, version, updatedAt }
 *   无记录返回空数组 version=0
 * - PUT  /api/me/quick-start → 200 { entries, version, updatedAt }
 *   接收 { entries, expectedVersion };校验 ≤8/去重/类型枚举
 *   CAS 版本冲突返回 409;成功返回最新快照
 *
 * 授权:控制器守卫链(Session→CurrentProfile)承担,身份键由服务端推导。
 * 数据归属:每 Profile 严格隔离(WHERE household_id=? AND profile_id=?)。
 */
import { and, eq } from 'drizzle-orm';
import { getDb } from '@platform/database/drizzle';
import { ProblemCode } from '@hmp/shared';
import { DomainError, createDomainError } from '@platform/http-common/domain-error';
import { profileQuickStart, type ProfileQuickStartRow } from '@platform/database/schema';

/** 快速启动项 */
export interface QuickStartEntry {
  type: 'channel' | 'category' | 'media';
  id: string;
  label: string;
  posterRef?: string | null;
}

/** 快速启动栏快照 */
export interface QuickStartSnapshot {
  entries: QuickStartEntry[];
  version: number;
  updatedAt: string;
}

/** PUT 命令 */
export interface QuickStartPutCommand {
  entries: QuickStartEntry[];
  expectedVersion: number;
}

const MAX_ENTRIES = 8;
const VALID_TYPES = new Set(['channel', 'category', 'media']);

function validateEntries(entries: QuickStartEntry[]): void {
  if (entries.length > MAX_ENTRIES) {
    throw new DomainError(400, ProblemCode.VALIDATION_FAILED, `最多 ${MAX_ENTRIES} 项`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.id || e.id.trim() === '') {
      throw new DomainError(400, ProblemCode.VALIDATION_FAILED, 'entry.id 不能为空');
    }
    if (!e.label || e.label.trim() === '') {
      throw new DomainError(400, ProblemCode.VALIDATION_FAILED, 'entry.label 不能为空');
    }
    if (!VALID_TYPES.has(e.type)) {
      throw new DomainError(400, ProblemCode.VALIDATION_FAILED, 'entry.type 必须为 channel/category/media');
    }
    const key = `${e.type}:${e.id}`;
    if (seen.has(key)) {
      throw new DomainError(400, ProblemCode.VALIDATION_FAILED, `重复 entry (type=${e.type}, id=${e.id})`);
    }
    seen.add(key);
  }
}

function rowToSnapshot(row: ProfileQuickStartRow): QuickStartSnapshot {
  return {
    entries: JSON.parse(row.entriesJson) as QuickStartEntry[],
    version: row.version,
    updatedAt: row.updatedAt,
  };
}

/** GET:无记录返回空数组 version=0(零写入) */
export function getQuickStart(householdId: string, profileId: string): QuickStartSnapshot {
  const row = getDb()
    .select()
    .from(profileQuickStart)
    .where(and(eq(profileQuickStart.householdId, householdId), eq(profileQuickStart.profileId, profileId)))
    .get();

  if (row === undefined) {
    return { entries: [], version: 0, updatedAt: '' };
  }
  return rowToSnapshot(row);
}

/** PUT:CAS 更新,成功返回最新快照;CAS 冲突 409 */
export function putQuickStart(
  householdId: string,
  profileId: string,
  command: QuickStartPutCommand,
): QuickStartSnapshot {
  validateEntries(command.entries);

  const db = getDb();
  const now = new Date().toISOString();

  const row = db
    .select({ version: profileQuickStart.version })
    .from(profileQuickStart)
    .where(and(eq(profileQuickStart.householdId, householdId), eq(profileQuickStart.profileId, profileId)))
    .get();

  if (row === undefined) {
    if (command.expectedVersion !== 0) {
      throw createDomainError('VERSION_CONFLICT', '版本冲突:expectedVersion 不为 0 但无已存在记录');
    }
    db.insert(profileQuickStart)
      .values({
        householdId,
        profileId,
        entriesJson: JSON.stringify(command.entries),
        version: 1,
        updatedAt: now,
      })
      .run();
    return { entries: command.entries, version: 1, updatedAt: now };
  }

  if (row.version !== command.expectedVersion) {
    throw createDomainError('VERSION_CONFLICT', `版本冲突:expected ${command.expectedVersion}, actual ${row.version}`);
  }

  const newVersion = row.version + 1;
  db.update(profileQuickStart)
    .set({
      entriesJson: JSON.stringify(command.entries),
      version: newVersion,
      updatedAt: now,
    })
    .where(and(eq(profileQuickStart.householdId, householdId), eq(profileQuickStart.profileId, profileId)))
    .run();

  return { entries: command.entries, version: newVersion, updatedAt: now };
}