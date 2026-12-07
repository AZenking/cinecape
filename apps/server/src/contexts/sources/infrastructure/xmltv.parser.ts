import { StringDecoder } from 'node:string_decoder';
import { createGunzip, type Gunzip } from 'node:zlib';
import type { Readable } from 'node:stream';
import { IMPORT_BUDGETS } from '@platform/config/import-budgets';
import { normalizeLogoUrl } from '@contexts/sources/infrastructure/logo-url';

/**
 * XMLTV 流式解析器(T024,research R2/R6):
 * - sax strict(strictEntities)流式解析,允许标准外部 DOCTYPE(不加载 DTD),
 *   拒绝内部 DTD 子集/实体声明/未知实体/畸形 XML/过深嵌套;
 * - 输入为 gzip 字节流(magic 1f 8b)时自动经 zlib 解压,压缩前后字节独立计数,不递归解压;
 * - XMLTV 时间必须携带时区,统一转 UTC;窗口缺省不过滤,传入窗口时仅保留相交节目(闭区间);
 * - channel id 重复、同频道节目时间重叠 → 该频道标记 conflicted;
 * - 014 T032(research R1/R5):channel 帧捕获**首个** `<icon src>` 属性并做解析层归一化
 *   (与 M3U tvg-logo 完全同族,共享 logo-url.ts 的 normalizeLogoUrl:trim、9~2048、
 *   仅 http/https,非法一律归 null,绝不抛错 —— FR-010:Logo 数据质量绝不阻塞导入);
 *   多 icon 行业惯例取首个为主图标,首个 icon 即锁定(缺失/非法按无 Logo 处理);
 * - 缺必要字段/非法时间/预算超限 → 整次失败(抛 XMLTVParseFailure,稳定 code),
 *   不截断、不跳过(FR-005);错误信息只含稳定描述,不含原始 XML 片段与 URL(脱敏要求);
 * - 上游把跨午夜的 stop 写成同日(23:59 → 00:04 且日期相同)时,仅当 +1 天后时长
 *   ≤ MAX_MIDNIGHT_ROLLOVER_MS 才按次日修正并计数;零时长/超长倒置跳过并计数,
 *   全部或 >5% 条目畸形时整次 TIME_INVALID(避免静默导入垃圾)。
 */

/** 稳定错误码:解析失败原因的唯一标识(导入任务 error_code、HTTP Problem Details 复用)。 */
export const FORMAT_INVALID = 'FORMAT_INVALID';
export const DOCTYPE_DENIED = 'DOCTYPE_DENIED';
export const UNKNOWN_ENTITY = 'UNKNOWN_ENTITY';
export const DEPTH_EXCEEDED = 'DEPTH_EXCEEDED';
export const BUDGET_TRANSFER = 'BUDGET_TRANSFER';
export const BUDGET_DECOMPRESSED = 'BUDGET_DECOMPRESSED';
export const BUDGET_ENTRIES = 'BUDGET_ENTRIES';
export const FIELD_TOO_LONG = 'FIELD_TOO_LONG';
export const TIME_INVALID = 'TIME_INVALID';
export const TIMEZONE_MISSING = 'TIMEZONE_MISSING';
export const REQUIRED_FIELD_MISSING = 'REQUIRED_FIELD_MISSING';
export const DUPLICATE_DECLINED = 'DUPLICATE_DECLINED';

/** 错误码集合(便于上层校验/穷举)。 */
export const XMLTV_ERROR = {
  FORMAT_INVALID,
  DOCTYPE_DENIED,
  UNKNOWN_ENTITY,
  DEPTH_EXCEEDED,
  BUDGET_TRANSFER,
  BUDGET_DECOMPRESSED,
  BUDGET_ENTRIES,
  FIELD_TOO_LONG,
  TIME_INVALID,
  TIMEZONE_MISSING,
  REQUIRED_FIELD_MISSING,
  DUPLICATE_DECLINED,
} as const;

export type XMLTVErrorCode = (typeof XMLTV_ERROR)[keyof typeof XMLTV_ERROR];

/** 解析失败:携带稳定 code;message 已脱敏(不含原文片段、URL、用户数据)。 */
export class XMLTVParseFailure extends Error {
  readonly code: XMLTVErrorCode;

  constructor(code: XMLTVErrorCode, message: string) {
    super(message);
    this.name = 'XMLTVParseFailure';
    this.code = code;
  }
}

/** 单个 XMLTV 频道声明(展示名可选,缺省为 null;icon 为首个 <icon src> 归一化产物,014 T032)。 */
export interface XMLTVChannel {
  xmltvChannelId: string;
  displayName: string | null;
  /**
   * 014 T032(014 data-model §1):channel 帧首个 `<icon src>` 归一化产物 ——
   * trim 后 9~2048 字符且仅 http/https scheme(原文保留,大小写/query 不改写);
   * 元素缺失/src 缺失/trim 超长/非法 scheme 一律 null(按缺失处理,FR-010 不失败)。
   * 值域与 0009 epg_channel.icon_url CHECK 一致,发布层永不写入会撞 CHECK 的地址。
   */
  iconUrl: string | null;
  /** Phase 3(0016):频道与节目的 `<category>` 去重聚合;无则 `[]` */
  categories: string[];
  /** Phase 3(0016):清晰度/能力标签(HD/4K/字幕等)去重聚合;无则 `[]` */
  capabilities: string[];
}

/** 单个节目(时间已归一 UTC;描述可选,缺省为 null)。 */
export interface XMLTVProgramme {
  xmltvChannelId: string;
  title: string;
  description: string | null;
  startsAtUtc: Date;
  endsAtUtc: Date;
}

/** 解析结果:conflictedChannelIds 为冲突频道 id 列表(重复声明或节目时间重叠)。 */
export interface XMLTVParseResult {
  channels: XMLTVChannel[];
  programmes: XMLTVProgramme[];
  conflictedChannelIds: Set<string> | string[];
  /** 上游 stop 同日写法的跨午夜修正条数(仅计数,供执行器告警;不改变节目语义) */
  midnightRollovers: number;
  /** 无法修正而跳过的节目窗口数(零时长/超长倒置;占比过高时整次解析抛错) */
  skippedInvalidProgrammes: number;
}

/**
/** 跨午夜 stop 同日期修正上限:23:59 → 00:04 这类生成器 bug 通常只跨几十分钟;
 * 超过 6 小时视为真实数据倒置(而不是午夜回卷),仍按非法时间整次失败。
 */
const MAX_MIDNIGHT_ROLLOVER_MS = 6 * 60 * 60 * 1000;

/** Phase 3(0016):quality 文本中能识别的清晰度关键词映射 */
const QUALITY_CAPABILITIES: Record<string, string> = {
  '4k': '4K',
  'uhd': '4K',
  'hd': 'HD',
  'high definition': 'HD',
  '1080p': 'HD',
  '720p': 'HD',
  '1080i': 'HD',
};

/** Phase 3(0016):频道名中包含的兜底能力标签(名中含关键词则标记对应 capability) */
const NAME_CAPABILITY_HINTS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\b4k\b/i, label: '4K' },
  { pattern: /\bhd\b/i, label: 'HD' },
  { pattern: /\buhd\b/i, label: '4K' },
];

/**
 * Phase 3(0016):从 quality 文本列表与 hasSubtitles 推导 capability 标签集合。
 */
function deriveCapabilities(qualityTexts: readonly string[], hasSubtitles: boolean): string[] {
  const caps = new Set<string>();
  for (const text of qualityTexts) {
    const lower = text.toLowerCase().trim();
    for (const [key, label] of Object.entries(QUALITY_CAPABILITIES)) {
      if (lower.includes(key)) {
        caps.add(label);
      }
    }
  }
  if (hasSubtitles) {
    caps.add('字幕');
  }
  return [...caps];
}

/**
 * Phase 3(0016):从频道名中兜底检测能力标签(4K/HD)。
 */
function nameCapabilityHints(displayName: string | null): string[] {
  if (displayName === null) return [];
  const caps = new Set<string>();
  for (const hint of NAME_CAPABILITY_HINTS) {
    if (hint.pattern.test(displayName)) {
      caps.add(hint.label);
    }
  }
  return [...caps];
}

/** 解析选项:窗口两端均可独立缺省;全部缺省 = 不过滤。 */
export interface XMLTVParseOptions {
  windowStartUtc?: Date;
  windowEndUtc?: Date;
}

/** sax@1.4.1 未随包发布类型声明,且不允许新增 @types 依赖:此处内联本解析器用到的最小 API 面。 */
interface SaxTagInfo {
  name: string;
  attributes: Record<string, string>;
}

interface SaxProcessingInstruction {
  name: string;
  body: string;
}

interface SaxParser {
  write(input: string): SaxParser;
  close(): void;
  onerror: ((error: Error) => void) | undefined;
  onopentag: ((tag: SaxTagInfo) => void) | undefined;
  onclosetag: ((tag: SaxTagInfo | string) => void) | undefined;
  ontext: ((text: string) => void) | undefined;
  ondoctype: ((doctype: string) => void) | undefined;
  onprocessinginstruction: ((pi: SaxProcessingInstruction) => void) | undefined;
}

type SaxModule = {
  parser: (strict: boolean, opt: { strictEntities: boolean }) => SaxParser;
};

let saxModulePromise: Promise<SaxModule> | null = null;

/**
 * 以非字面量动态导入加载 sax(绕过 TS 对无类型包的解析报错),结果缓存复用。
 * sax 是 CJS 包:ESM 运行时(tsx watch / node dist)的互操作把包主对象放在
 * `default` 上;vitest 的转换互操作则直接暴露在命名空间。两种形态都要兼容,
 * 否则运行时出现 `sax.parser is not a function`(vitest 单测不可见的偏差)。
 */
function loadSaxModule(): Promise<SaxModule> {
  saxModulePromise ??= (async () => {
    const mod = (await import('sax' as string)) as unknown as Record<string, unknown> & {
      default?: unknown;
    };
    const candidate = (mod.default ?? mod) as Partial<SaxModule> | undefined;
    if (candidate && typeof candidate.parser === 'function') {
      return candidate as SaxModule;
    }
    // 兜底:再探一层命名空间属性(某些互操作的双层包装)
    const nested = (mod.default as Record<string, unknown> | undefined)?.default as
      | Partial<SaxModule>
      | undefined;
    if (nested && typeof nested.parser === 'function') {
      return nested as SaxModule;
    }
    throw new Error('sax 模块加载失败:未找到 parser 工厂(运行时互操作形态未知)');
  })();
  return saxModulePromise;
}

/** 解析栈帧:channel/programme 载体帧与文本字段帧(title/desc/display-name/category/quality)。 */
type Frame =
  | { kind: 'other' }
  | {
      kind: 'field';
      field: 'display-name' | 'title' | 'desc' | 'category' | 'quality';
      textParts: string[];
      textBytes: number;
    }
  | {
      kind: 'channel';
      channelId: string;
      displayName: string | null;
      displayNameLocked: boolean;
      /** 014 T032:首个 icon 的归一化 src;null = 首个 icon 缺失/非法(锁定后不再改写) */
      iconUrl: string | null;
      /** 首个 icon 已见(无论合法与否)即锁定:多 icon 只取首个 */
      iconLocked: boolean;
      /** Phase 3(0016):频道级 category 去重集合 */
      categories: Set<string>;
    }
  | {
      kind: 'programme';
      channelId: string;
      startsAtUtc: Date;
      endsAtUtc: Date;
      title: string | null;
      description: string | null;
      titleCommitted: boolean;
      descCommitted: boolean;
      /** Phase 3(0016):节目级 category 去重集合(聚合到频道) */
      categories: Set<string>;
      /** Phase 3(0016):节目级 capability(HasSubtitles 标记) */
      hasSubtitles: boolean;
      /** Phase 3(0016):<video><quality> 文本收集(capability 检测用) */
      qualityTexts: string[];
    };

/** XMLTV 时间:YYYYMMDDHHmmss [+-]HHMM(或 Z);必须带时区,输出 UTC。 */
function parseXmltvTime(
  raw: string,
  failOnce: (code: XMLTVErrorCode, message: string) => void,
): Date | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-]\d{4}|Z))?$/.exec(raw);
  if (match === null) {
    failOnce(TIME_INVALID, 'XMLTV 时间格式非法,应为 YYYYMMDDHHmmss 加时区(+HHMM/-HHMM 或 Z)');
    return null;
  }
  const tz = match[7];
  if (tz === undefined) {
    failOnce(TIMEZONE_MISSING, 'XMLTV 时间必须携带时区(+HHMM/-HHMM 或 Z)');
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  let offsetMinutes = 0;
  if (tz !== 'Z') {
    const sign = tz.startsWith('-') ? -1 : 1;
    const offsetHour = Number(tz.slice(1, 3));
    const offsetMinute = Number(tz.slice(3, 5));
    if (
      !Number.isInteger(offsetHour) ||
      offsetHour < 0 ||
      offsetHour > 23 ||
      !Number.isInteger(offsetMinute) ||
      offsetMinute < 0 ||
      offsetMinute > 59
    ) {
      failOnce(TIME_INVALID, 'XMLTV 时间的时区偏移非法');
      return null;
    }
    offsetMinutes = sign * (offsetHour * 60 + offsetMinute);
  }

  // 日历溢出检测(如 20260230、25 时):先对未加偏移的 UTC 原值回读比对各分量。
  const rawMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const rawDate = new Date(rawMs);
  if (
    rawDate.getUTCFullYear() !== year ||
    rawDate.getUTCMonth() !== month - 1 ||
    rawDate.getUTCDate() !== day ||
    rawDate.getUTCHours() !== hour ||
    rawDate.getUTCMinutes() !== minute ||
    rawDate.getUTCSeconds() !== second
  ) {
    failOnce(TIME_INVALID, 'XMLTV 时间不是日历中存在的时刻');
    return null;
  }
  // 再应用时区偏移换算为 UTC 时刻。
  return new Date(rawMs - offsetMinutes * 60 * 1000);
}

function toBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  // Uint8Array 视图(含裸 Buffer 被逐字节迭代后的 number 等)按视图字节重建,
  // 避免把「字节数值」误转为十进制文本(曾致 sax 收到 "60" 而非 "<")。
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView;
    return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  }
  return Buffer.from(String(value), 'utf8');
}

/** 把 Readable/AsyncIterable 归一为 Buffer 异步生成器;提前终止时向上关闭底层流。
 *  注意:Buffer/Uint8Array 本身是同步可迭代(逐字节),必须整体视为单个 chunk,
 *  只有真正的流/异步可迭代才逐块展开。 */
async function* toBufferIterator(
  input: Readable | AsyncIterable<Buffer> | Buffer,
): AsyncGenerator<Buffer> {
  if (Buffer.isBuffer(input)) {
    yield input;
    return;
  }
  if (ArrayBuffer.isView(input)) {
    yield toBuffer(input);
    return;
  }
  for await (const chunk of input as AsyncIterable<unknown>) {
    yield toBuffer(chunk);
  }
}

async function closeIterator(iterator: AsyncGenerator<Buffer>): Promise<void> {
  try {
    await iterator.return(undefined);
  } catch {
    // 关闭失败不影响主失败语义
  }
}

/** 等待 gunzip 背压释放;error/close 时同样放行以免悬挂。 */
function waitForDrain(stream: Gunzip): Promise<void> {
  return new Promise<void>((resolve) => {
    const release = (): void => {
      stream.off('drain', release);
      stream.off('close', release);
      resolve();
    };
    stream.once('drain', release);
    stream.once('close', release);
  });
}

/**
 * 解析 XMLTV 流。
 * @param input 明文或 gzip 压缩的 XMLTV 字节流(Readable 或 AsyncIterable<Buffer>)
 * @param opts 刷新窗口(缺省不过滤);仅保留与 [windowStartUtc, windowEndUtc] 闭区间相交的节目
 * @throws XMLTVParseFailure 任一安全/预算/格式/字段条件不满足时整次失败
 */
export async function parseXMLTV(
  input: Readable | AsyncIterable<Buffer> | Buffer,
  opts: XMLTVParseOptions = {},
): Promise<XMLTVParseResult> {
  const sax = await loadSaxModule();
  const parser = sax.parser(true, { strictEntities: true });

  // —— 失败通道:首个失败生效,后续事件全部短路 ——
  let failure: XMLTVParseFailure | null = null;
  const failOnce = (code: XMLTVErrorCode, message: string): void => {
    if (failure === null) {
      failure = new XMLTVParseFailure(code, message);
    }
  };

  // —— 收集状态 ——
  const channels: XMLTVChannel[] = [];
  const channelDisplayNames = new Map<string, string | null>();
  const collectedProgrammes: XMLTVProgramme[] = [];
  const conflictedChannelIds = new Set<string>();
  /** Phase 3(0016):频道 ID → 聚合的 categories 与 capabilities(节目级数据晚于频道声明到达时补集) */
  const channelMeta = new Map<string, { categories: Set<string>; capabilities: Set<string> }>();
  const stack: Frame[] = [];
  let depth = 0;
  let sawRoot = false;
  let programmeCount = 0;
  /** 上游跨午夜 stop 同日写法的修正计数(只计数,不改变其余语义) */
  let midnightRollovers = 0;
  /** 无法安全修正的节目窗口(零时长/超长倒置):跳过并计数,占比过高时整次失败 */
  let invalidProgrammeWindows = 0;

  parser.onerror = (error: Error): void => {
    // sax strict 的未知实体错误消息含 entity 字样;其余按畸形 XML 处理。
    if (/entity/i.test(error?.message ?? '')) {
      failOnce(UNKNOWN_ENTITY, 'XMLTV 文档包含未声明的实体');
    } else {
      failOnce(FORMAT_INVALID, 'XMLTV 文档不是合法的 XML');
    }
  };
  parser.ondoctype = (raw?: string): void => {
    // 行业 XMLTV 普遍声明外部 DTD(`<!DOCTYPE tv SYSTEM "xmltv.dtd"`);sax 不加载
    // 外部 DTD,strictEntities 也拒绝未声明实体,故外部声明可安全放行。
    // 内部子集(`[ ... ]`)可声明实体(实体膨胀/XXE),一律拒绝。
    const doctype = typeof raw === 'string' ? raw : '';
    if (doctype.includes('[') || /<!ENTITY/i.test(doctype)) {
      failOnce(DOCTYPE_DENIED, 'XMLTV 文档不允许包含内部 DTD 子集或实体声明');
    }
  };
  parser.onprocessinginstruction = (pi: SaxProcessingInstruction): void => {
    // `<?xml ...?>` 文档声明同样走 PI 事件,必须放行;其余处理指令按声明类结构拒绝。
    if (pi.name.toLowerCase() !== 'xml') {
      failOnce(DOCTYPE_DENIED, 'XMLTV 文档不允许包含处理指令');
    }
  };

  parser.onopentag = (tag: SaxTagInfo): void => {
    if (failure !== null) return;
    depth += 1;
    if (depth > IMPORT_BUDGETS.XMLTV_MAX_DEPTH) {
      failOnce(DEPTH_EXCEEDED, `XMLTV 元素嵌套超过 ${IMPORT_BUDGETS.XMLTV_MAX_DEPTH} 层上限`);
      return;
    }
    if (stack.length === 0) {
      sawRoot = true;
    }
    const parent = stack[stack.length - 1];

    if (tag.name === 'channel') {
      const channelId = (tag.attributes['id'] ?? '').trim();
      if (channelId === '') {
        failOnce(REQUIRED_FIELD_MISSING, 'channel 缺少 id 属性');
        return;
      }
      stack.push({ kind: 'channel', channelId, displayName: null, displayNameLocked: false, iconUrl: null, iconLocked: false, categories: new Set() });
      return;
    }

    if (tag.name === 'programme') {
      programmeCount += 1;
      if (programmeCount > IMPORT_BUDGETS.XMLTV_MAX_PROGRAMMES) {
        failOnce(BUDGET_ENTRIES, `XMLTV 节目数量超过 ${IMPORT_BUDGETS.XMLTV_MAX_PROGRAMMES} 上限`);
        return;
      }
      const channelId = (tag.attributes['channel'] ?? '').trim();
      const startRaw = (tag.attributes['start'] ?? '').trim();
      const stopRaw = (tag.attributes['stop'] ?? '').trim();
      const missing: string[] = [];
      if (channelId === '') missing.push('channel');
      if (startRaw === '') missing.push('start');
      if (stopRaw === '') missing.push('stop');
      if (missing.length > 0) {
        failOnce(REQUIRED_FIELD_MISSING, `programme 缺少 ${missing.join('/')} 属性`);
        return;
      }
      const startsAtUtc = parseXmltvTime(startRaw, failOnce);
      if (startsAtUtc === null) return;
      const parsedEnd = parseXmltvTime(stopRaw, failOnce);
      if (parsedEnd === null) return;
      let endsAtUtc = parsedEnd;
      if (endsAtUtc.getTime() <= startsAtUtc.getTime()) {
        const rolledMs = endsAtUtc.getTime() + 24 * 60 * 60 * 1000;
        if (rolledMs > startsAtUtc.getTime() && rolledMs - startsAtUtc.getTime() <= MAX_MIDNIGHT_ROLLOVER_MS) {
          // 跨午夜 stop 被写成同日:修正为次日,计数后继续(不丢节目、不失败整次)
          endsAtUtc = new Date(rolledMs);
          midnightRollovers += 1;
        } else {
          // 零时长(start==stop)或超过修正上限的倒置:跳过该条并计数;
          // 若畸形条目占比过高(源整体损坏),在解析结束时统一抛 TIME_INVALID,
          // 避免"静默导入垃圾"。
          // 注意:跳过是「丢弃语义」而非「忽略元素」——programme 帧仍须占位,
          // 否则它的 </programme> 会错位 pop 父帧,元素栈与 depth 记账漂移,
          // 上游一旦出现 start==stop(真实聚合源常见)就误报 DEPTH_EXCEEDED。
          invalidProgrammeWindows += 1;
          stack.push({ kind: 'other' });
          return;
        }
      }
      stack.push({
        kind: 'programme',
        channelId,
        startsAtUtc,
        endsAtUtc,
        title: null,
        description: null,
        titleCommitted: false,
        descCommitted: false,
        categories: new Set(),
        hasSubtitles: false,
        qualityTexts: [],
      });
      return;
    }

    // 014 T032:channel 帧内 icon 捕获 —— src 属性是唯一取值面,首个 icon 元素即锁定
    // (缺失/非法归 null,FR-010 不失败不重试后续 icon;research R1「首个为主图标」)。
    // icon 的载荷在属性不在文本,故不走文本字段帧;icon 内嵌套内容按 other 帧忽略
    // (无文本累积,内存有界)。归一化沿 M3U tvg-logo 同一实现(logo-url.ts)。
    if (parent !== undefined && parent.kind === 'channel' && tag.name === 'icon' && !parent.iconLocked) {
      parent.iconLocked = true;
      parent.iconUrl = normalizeLogoUrl(tag.attributes['src'] ?? null);
    }

    // Phase 3(0016):programme 帧内 <subtitles> 元素 → 标记 hasSubtitles
    if (parent !== undefined && parent.kind === 'programme' && tag.name === 'subtitles') {
      parent.hasSubtitles = true;
    }

    // 文本字段帧:channel 下的 display-name/category、programme 下的 title/desc/category、video 下的 quality。
    const field =
      parent !== undefined && parent.kind === 'channel' && tag.name === 'display-name'
        ? ('display-name' as const)
        : parent !== undefined && parent.kind === 'channel' && tag.name === 'category'
          ? ('category' as const)
          : parent !== undefined && parent.kind === 'programme' && (tag.name === 'title' || tag.name === 'desc')
            ? (tag.name as 'title' | 'desc')
            : parent !== undefined && parent.kind === 'programme' && tag.name === 'category'
              ? ('category' as const)
              : parent !== undefined && parent.kind === 'other' && tag.name === 'quality'
                ? // <video><quality> 嵌套:检查祖父是否为 programme
                  stack.length >= 3 && stack[stack.length - 2]?.kind === 'programme'
                  ? ('quality' as const)
                  : null
                : null;
    stack.push(
      field === null
        ? { kind: 'other' }
        : { kind: 'field', field, textParts: [], textBytes: 0 },
    );
  };

  parser.ontext = (text: string): void => {
    if (failure !== null) return;
    const top = stack[stack.length - 1];
    if (top === undefined || top.kind !== 'field') return;
    top.textParts.push(text);
    top.textBytes += Buffer.byteLength(text, 'utf8');
    if (top.textBytes > IMPORT_BUDGETS.XMLTV_MAX_FIELD_BYTES) {
      failOnce(FIELD_TOO_LONG, `${top.field} 字段超过单字段字节上限`);
    }
  };

  parser.onclosetag = (): void => {
    if (failure !== null) return;
    const frame = stack.pop();
    if (frame === undefined) return;
    depth -= 1;

    if (frame.kind === 'field') {
      const text = frame.textParts.join('').trim();
      const parent = stack[stack.length - 1];
      if (parent === undefined || text === '') return;
      if (frame.field === 'display-name' && parent.kind === 'channel' && !parent.displayNameLocked) {
        parent.displayName = text;
        parent.displayNameLocked = true;
      } else if (frame.field === 'title' && parent.kind === 'programme' && !parent.titleCommitted) {
        parent.title = text;
        parent.titleCommitted = true;
      } else if (frame.field === 'desc' && parent.kind === 'programme' && !parent.descCommitted) {
        parent.description = text;
        parent.descCommitted = true;
      } else if (frame.field === 'category') {
        // Phase 3(0016):channel 或 programme 下的 <category> 去重收集
        if (parent.kind === 'channel' || parent.kind === 'programme') {
          parent.categories.add(text);
        }
      } else if (frame.field === 'quality') {
        // Phase 3(0016):<video><quality> 文本收集(祖父为 programme)
        if (stack.length >= 2) {
          const grandparent = stack[stack.length - 2];
          if (grandparent?.kind === 'programme') {
            (grandparent as Extract<typeof grandparent, { kind: 'programme' }>).qualityTexts.push(text);
          }
        }
      }
      return;
    }

    if (frame.kind === 'channel') {
      const existing = channelDisplayNames.get(frame.channelId);
      if (existing === undefined) {
        channelDisplayNames.set(frame.channelId, frame.displayName);
        // Phase 3(0016):记录频道级 category 供后聚合;capability 稍后由节目数据与名称兜底补齐
        const meta = channelMeta.get(frame.channelId);
        if (meta !== undefined) {
          for (const cat of frame.categories) meta.categories.add(cat);
        } else {
          channelMeta.set(frame.channelId, { categories: new Set(frame.categories), capabilities: new Set() });
        }
        channels.push({ xmltvChannelId: frame.channelId, displayName: frame.displayName, iconUrl: frame.iconUrl, categories: [], capabilities: [] });
      } else {
        // 同一 id 重复声明(完全同名或别名):以首个声明为准并标记冲突频道,
        // 不整次失败——真实聚合源(如多台标合并)普遍如此;冲突频道不参与自动绑定,
        // 但节目仍按 channel id 导入,不影响其余频道。
        conflictedChannelIds.add(frame.channelId);
      }
      return;
    }

    if (frame.kind === 'programme') {
      if (frame.title === null) {
        failOnce(REQUIRED_FIELD_MISSING, 'programme 缺少 title 字段');
        return;
      }
      // Phase 3(0016):将节目级 categories 与 capabilities 聚合到频道元数据
      const meta = channelMeta.get(frame.channelId);
      if (meta !== undefined) {
        for (const cat of frame.categories) meta.categories.add(cat);
        for (const cap of deriveCapabilities(frame.qualityTexts, frame.hasSubtitles)) {
          meta.capabilities.add(cap);
        }
      } else {
        channelMeta.set(frame.channelId, {
          categories: new Set(frame.categories),
          capabilities: new Set(deriveCapabilities(frame.qualityTexts, frame.hasSubtitles)),
        });
      }
      collectedProgrammes.push({
        xmltvChannelId: frame.channelId,
        title: frame.title,
        description: frame.description,
        startsAtUtc: frame.startsAtUtc,
        endsAtUtc: frame.endsAtUtc,
      });
    }
  };

  // —— 流驱动:字节计数 → gzip 探测/解压 → UTF-8 解码 → sax ——
  let transferBytes = 0;
  let decompressedBytes = 0;
  const decoder = new StringDecoder('utf8');
  const feed = (text: string): void => {
    if (failure !== null || text === '') return;
    parser.write(text);
  };
  const consumePlain = (chunk: Buffer): boolean => {
    decompressedBytes += chunk.length;
    if (decompressedBytes > IMPORT_BUDGETS.XMLTV_MAX_DECOMPRESSED_BYTES) {
      failOnce(BUDGET_DECOMPRESSED, `XMLTV 解压后字节超过 ${IMPORT_BUDGETS.XMLTV_MAX_DECOMPRESSED_BYTES} 上限`);
      return false;
    }
    feed(decoder.write(chunk));
    return failure === null;
  };

  const iterator = toBufferIterator(input);
  try {
    // gzip 魔数探测:至少积累 2 字节再判定;判定一次后不再改变(不递归解压)。
    let pending: Buffer | null = null;
    let gzipMode: boolean | null = null;
    let gunzip: Gunzip | null = null;
    let outputPump: Promise<void> | null = null;

    for (let step = await iterator.next(); step.done !== true; step = await iterator.next()) {
      const chunk = toBuffer(step.value);
      transferBytes += chunk.length;
      if (transferBytes > IMPORT_BUDGETS.XMLTV_MAX_TRANSFER_BYTES) {
        failOnce(BUDGET_TRANSFER, `XMLTV 传输字节超过 ${IMPORT_BUDGETS.XMLTV_MAX_TRANSFER_BYTES} 上限`);
        break;
      }

      if (gzipMode === null) {
        pending = pending === null ? chunk : Buffer.concat([pending, chunk]);
        if (pending.length < 2) continue;
        gzipMode = pending[0] === 0x1f && pending[1] === 0x8b;
        if (!gzipMode) {
          const head = pending;
          pending = null;
          if (!consumePlain(head)) break;
          continue;
        }
        // gzip 分支:解压输出独立计数并喂给 sax;输入侧继续按压缩字节计入传输预算。
        gunzip = createGunzip();
        const gz = gunzip;
        outputPump = (async (): Promise<void> => {
          try {
            for await (const out of gz) {
              if (failure !== null) return;
              if (!consumePlain(toBuffer(out))) return;
            }
          } catch {
            failOnce(FORMAT_INVALID, 'XMLTV 的 gzip 数据无法解压');
          }
        })();
        const first = pending;
        pending = null;
        try {
          if (!gunzip.write(first)) await waitForDrain(gunzip);
        } catch {
          break;
        }
        if (failure !== null) break;
        continue;
      }

      if (gzipMode) {
        const gz = gunzip;
        if (gz === null) break;
        try {
          if (!gz.write(chunk)) await waitForDrain(gz);
        } catch {
          break;
        }
        if (failure !== null) break;
      } else {
        if (!consumePlain(chunk)) break;
      }
    }

    // 输入流在魔数判定前结束(总量不足 2 字节):按明文残留处理。
    if (gzipMode === false && pending !== null) {
      consumePlain(pending);
    }
    pending = null;

    if (gunzip !== null && outputPump !== null) {
      gunzip.end();
      await outputPump;
    }
  } catch (error) {
    if (error instanceof XMLTVParseFailure) throw error;
    failOnce(FORMAT_INVALID, 'XMLTV 输入流读取失败');
  } finally {
    await closeIterator(iterator);
  }

  if (failure !== null) throw failure;
  feed(decoder.end()); // 冲刷跨块多字节残尾
  parser.close(); // 触发未闭合标签等 strict 收尾错误
  if (failure !== null) throw failure;
  if (!sawRoot) {
    throw new XMLTVParseFailure(FORMAT_INVALID, 'XMLTV 文档缺少根元素');
  }

  // —— 后处理:窗口过滤(闭区间相交)→ 完全相同去重 → 同频道重叠扫描 ——
  const windowStartMs = opts.windowStartUtc?.getTime() ?? null;
  const windowEndMs = opts.windowEndUtc?.getTime() ?? null;
  const retained = collectedProgrammes.filter((programme) => {
    if (windowStartMs !== null && programme.endsAtUtc.getTime() < windowStartMs) return false;
    if (windowEndMs !== null && programme.startsAtUtc.getTime() > windowEndMs) return false;
    return true;
  });

  // 身份键 = 频道 + 起止时间:完全相同(含 title/desc)去重不算冲突;同键不同记录为重叠冲突。
  const seenByKey = new Map<string, XMLTVProgramme>();
  const programmes: XMLTVProgramme[] = [];
  for (const programme of retained) {
    const key = `${programme.xmltvChannelId}\u0000${programme.startsAtUtc.getTime()}\u0000${programme.endsAtUtc.getTime()}`;
    const previous = seenByKey.get(key);
    if (previous === undefined) {
      seenByKey.set(key, programme);
      programmes.push(programme);
      continue;
    }
    if (previous.title !== programme.title || previous.description !== programme.description) {
      conflictedChannelIds.add(programme.xmltvChannelId);
    }
  }

  // 逐频道按开始时间扫描:任两条区间相交(相邻不算)即标记冲突;窗口外已丢弃的节目不参与。
  const byChannel = new Map<string, XMLTVProgramme[]>();
  for (const programme of programmes) {
    const list = byChannel.get(programme.xmltvChannelId);
    if (list === undefined) {
      byChannel.set(programme.xmltvChannelId, [programme]);
    } else {
      list.push(programme);
    }
  }
  for (const [channelId, list] of byChannel) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(
      (a, b) =>
        a.startsAtUtc.getTime() - b.startsAtUtc.getTime() ||
        a.endsAtUtc.getTime() - b.endsAtUtc.getTime(),
    );
    const first = sorted[0];
    if (first === undefined) continue;
    let maxEndMs = first.endsAtUtc.getTime();
    for (const item of sorted.slice(1)) {
      if (item.startsAtUtc.getTime() < maxEndMs) {
        conflictedChannelIds.add(channelId);
      }
      if (item.endsAtUtc.getTime() > maxEndMs) {
        maxEndMs = item.endsAtUtc.getTime();
      }
    }
  }

  // 畸形窗口预算:全部非法,或占比 >5%,整次失败;否则按"跳过坏条目"导入。
  const validProgrammeCount = programmeCount - invalidProgrammeWindows;
  if (
    programmeCount > 0 &&
    (validProgrammeCount === 0 || invalidProgrammeWindows / programmeCount > 0.05)
  ) {
    failOnce(TIME_INVALID, `XMLTV 节目时间非法条目过多(${invalidProgrammeWindows} 条)`);
  }
  if (failure !== null) throw failure;

  // Phase 3(0016):后聚合——将节目级 categories/capabilities 并入频道,并补齐名称兜底 capability
  for (const channel of channels) {
    const meta = channelMeta.get(channel.xmltvChannelId);
    if (meta !== undefined) {
      channel.categories = [...meta.categories];
      // 名称兜底(HD/4K)与解析能力合并去重
      for (const hint of nameCapabilityHints(channel.displayName)) {
        meta.capabilities.add(hint);
      }
      channel.capabilities = [...meta.capabilities];
    } else {
      channel.categories = [];
      channel.capabilities = nameCapabilityHints(channel.displayName);
    }
  }

  return {
    channels,
    programmes,
    conflictedChannelIds: Array.from(conflictedChannelIds),
    midnightRollovers,
    skippedInvalidProgrammes: invalidProgrammeWindows,
  };
}
