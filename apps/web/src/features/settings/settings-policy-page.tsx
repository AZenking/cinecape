/**
 * 内容权限页(T133,US8;FR-036;T025 数据层迁移;013/ADR-0017 演进;
 * 头像栏 + 年龄方卡 + 白名单卡 + 点播海报卡片演进):
 * - 目标成员选择统一为头像栏(ProfileAvatarBar):选中头像更大并精确居中,
 *   点击/键盘切换;仅有在编辑草稿存在脏数据时经 useUnsavedGuard.confirmDiscard
 *   明确确认后才切换,避免误丢编辑;保存进行中禁用头像栏,避免切换/保存竞态;
 * - 档案列表与目标档案策略均经 useAppQuery(settings 域硬请求):isPending 门控 /
 *   isError RetryableAlert(formatApiError + 重试)/ 成功出主体;目标切换以
 *   key={profileId} 重挂编辑器 —— settings.policy 键无档案参数(键工厂固定),
 *   重挂保证新目标必以 isPending 硬请求起始,绝不显示上一档案的缓存策略;
 * - 年龄等级为 0/6/12/15/18 方形卡片:单选语义,累计高亮(选 12 高亮 0/6/12,
 *   选中卡描边更强);非预设的自定义值按数值插入为额外方卡 —— 方卡集合同时取
 *   服务端现值与草稿值,故点预设后该自定义卡仍留在同一草稿内可点回,保存成功
 *   (服务端值更新为预设)后才消失;「未评级(UR)」为独立开关,与方卡同排且可换行;
 * - 频道白名单卡逐条显示台标名与移除;「添加频道」打开管理目录选择器
 *   (搜索/分页/多选),确认后去重合并进草稿;未解析的旧 ID 保留为可移除行
 *   (是否清除由用户决定),图片失败回退首字;
 * - 点播区受 VOD_ENABLED 门控:关闭时隐藏电视剧/电影海报分组与允许/禁止名单
 *   编辑器,但保存名单时仍原样回传服务端现值(允许/禁止名单不丢失);开启时
 *   电视剧/电影分组海报卡,各自类型添加,同用 allowedMediaIds;其他类型与无法
 *   解析的条目、以及禁止名单仍可管理;
 * - 等级与未评级保存(PUT policy)与名单整体替换(PUT lists)均为常规管理操作
 *   (013/ADR-0017:常规运维免当次密码;CAS 照旧);成功后失效 settings.policy 键
 *   以服务端真值回填,且只清理本次成功保存对应的草稿覆盖层;
 * - 409 VERSION_CONFLICT 提示冲突,失效已触发按现值重读,对应草稿复位,不静默覆盖;
 * - 授权失效立即隐藏主体,重新解锁后解锁门卸载重挂,硬请求重读最新版本。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Plus, X } from 'lucide-react';
import { LoadingSpinner, RetryableAlert, useAppToast } from '../../shared/ui';
import { useAppMutation, useAppQuery } from '../../shared/query/hooks';
import { queryKeys } from '../../shared/query/keys';
import { formatApiError } from '../../shared/query/error';
import { privateFetch } from '../../shared/fetch';
import { VOD_ENABLED } from '../../shared/feature-flags';
import { ProfileAvatarBar } from '../profiles/profile-avatar-bar';
import { CatalogPickerModal } from './components/CatalogPickerModal';
import { classifySettingsWriteError } from './shared/access-expiry';
import type { CandidateDto, PolicyDto, ProfileSummary } from './shared/settings-api';
import { useCatalogIndex } from './shared/use-catalog-index';
import { useSettingsAccess } from './settings-access-provider';
import { useSettingsPageMeta } from './settings-modules';
import { SettingsPageHeader } from './shared/settings-page-header';
import { useUnsavedGuard } from './shared/unsaved-guard';

/** 预设年龄等级(方卡固定次序);自定义数值按数值插入 */
const LEVELS: readonly number[] = [0, 6, 12, 15, 18];

function levelLabel(level: number): string {
  return level === 18 ? '18+' : `${level}+`;
}

function levelHint(level: number): string {
  return level === 0 ? '全年龄' : level === 18 ? '全部内容' : `0~${level} 岁`;
}

/** 合并等级方卡:预设 + 非预设自定义值(按数值排序,保持累计高亮语义)
 *
 * `current` 为草稿值,`serverValue` 为服务端现值:两者都参与方卡集合生成,
 * 这样把自定义等级(如 9)改点预设(如 12)后,9 的方卡仍留在同一草稿内可点回;
 * 只有保存成功、服务端值也随之变为预设后,该自定义卡才自然消失。
 */
export function levelCardsOf(current: number, serverValue: number = current): number[] {
  const values = new Set<number>(LEVELS);
  for (const value of [current, serverValue]) {
    if (Number.isInteger(value) && value >= 0 && value <= 18) {
      values.add(value);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/** 草稿覆盖层:仅承载用户编辑过的字段,底座始终为服务端现值(渲染期派生) */
type PolicyDraftOverrides = Partial<
  Pick<PolicyDto, 'maxContentLevel' | 'allowUnrated' | 'allowedMediaIds' | 'blockedMediaIds' | 'allowedChannelIds'>
>;

const LIST_OVERRIDE_KEYS = ['allowedMediaIds', 'blockedMediaIds', 'allowedChannelIds'] as const;

export function SettingsPolicyPage(): ReactNode {
  const access = useSettingsAccess();
  const { title } = useSettingsPageMeta();
  const [targetId, setTargetId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const guard = useUnsavedGuard(dirty);

  const profilesQuery = useAppQuery<ProfileSummary[]>({
    domain: 'settings',
    queryKey: queryKeys.settings.profiles(),
    queryFn: ({ signal }) => privateFetch<ProfileSummary[]>('/settings/profiles', { signal }),
  });

  // 管理主体读取得到 403 SETTINGS_ACCESS_*:立即回到锁定态(解锁门随之隐藏本页)
  useEffect(() => {
    if (profilesQuery.isError && classifySettingsWriteError(profilesQuery.error) === 'access-lost') {
      access.handleAccessLost();
    }
  }, [profilesQuery.isError, profilesQuery.error, access]);

  const profiles = profilesQuery.data ?? null;
  // 缺省目标:首个可用档案;显式选择已不存在时(被删/换家庭)回退到缺省,
  // 避免选中态指向不存在的成员而渲染空编辑器
  const activeId =
    targetId !== null && profiles?.some((profile) => profile.id === targetId) === true
      ? targetId
      : (profiles?.find((profile) => profile.status === 'active')?.id ?? null);
  const activeProfile = profiles?.find((profile) => profile.id === activeId) ?? null;

  const selectTarget = (profileId: string): void => {
    if (profileId === activeId || saving) {
      return;
    }
    const commit = (): void => {
      setDirty(false); // 旧编辑器卸载,其草稿随卸载丢弃
      setTargetId(profileId);
    };
    if (!dirty) {
      commit();
      return;
    }
    void guard.confirmDiscard().then((leave) => {
      if (leave) {
        commit();
      }
    });
  };

  return (
    <section aria-label={`设置 · ${title}`} className="flex flex-1 flex-col gap-6">
      <SettingsPageHeader description="为每位成员设置合适的观看范围" />
      {profilesQuery.isPending ? <LoadingSpinner label="正在读取档案…" /> : null}
      {profilesQuery.isError ? (
        <RetryableAlert
          title="读取失败"
          description={formatApiError(profilesQuery.error)}
          onRetry={() => void profilesQuery.refetch()}
        />
      ) : null}
      {profiles !== null ? (
        <Card className="w-full gap-3 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
          <CardHeader className="px-5 pb-1 pt-5">
            <CardTitle role="heading" aria-level={3} className="text-sm leading-6">目标成员</CardTitle>
            <CardDescription>选中头像以查看并编辑该成员的内容范围</CardDescription>
          </CardHeader>
          <CardContent className="px-2 pb-3 pt-1">
            <ProfileAvatarBar
              profiles={profiles}
              selectedId={activeId}
              onSelect={selectTarget}
              isDisabled={saving}
              ariaLabel="选择要配置内容范围的成员"
            />
          </CardContent>
        </Card>
      ) : null}
      {/* 编辑器按目标档案重挂:settings.policy 为无参键,切换目标必经重挂硬请求,
          杜绝上一档案的缓存策略闪现(契约:settings 域绝不渲染缓存旧值) */}
      {activeId !== null && activeProfile !== null ? (
        <PolicyEditor
          key={activeId}
          profile={activeProfile}
          onDirtyChange={setDirty}
          onSavingChange={setSaving}
        />
      ) : null}
    </section>
  );
}

function PolicyEditor({
  profile,
  onDirtyChange,
  onSavingChange,
}: {
  profile: ProfileSummary;
  onDirtyChange: (dirty: boolean) => void;
  onSavingChange: (saving: boolean) => void;
}): ReactNode {
  const access = useSettingsAccess();
  const toast = useAppToast();
  const profileId = profile.id;
  const [overrides, setOverrides] = useState<PolicyDraftOverrides>({});
  const [picker, setPicker] = useState<'channel' | 'allowed-series' | 'allowed-movie' | 'blocked' | null>(null);

  const policyQuery = useAppQuery<PolicyDto>({
    domain: 'settings',
    queryKey: queryKeys.settings.policy(),
    queryFn: ({ signal }) => privateFetch<PolicyDto>(`/settings/profiles/${profileId}/policy`, { signal }),
  });

  // 管理主体读取得到 403 SETTINGS_ACCESS_*:立即回到锁定态(解锁门随之隐藏本页)
  useEffect(() => {
    if (policyQuery.isError && classifySettingsWriteError(policyQuery.error) === 'access-lost') {
      access.handleAccessLost();
    }
  }, [policyQuery.isError, policyQuery.error, access]);

  const policy = policyQuery.data ?? null;
  const draft: PolicyDto | null = policy === null ? null : { ...policy, ...overrides };
  const isDirty = Object.keys(overrides).length > 0;

  // 目录回填按「每个名单一次」而非「每个卡片一次」:允许名单被海报组与其他条目
  // 多卡共用,统一解析后下发,避免同一 ids 集合重复请求。
  const emptyIds: readonly string[] = [];
  // 点播关闭时不渲染允许/禁止卡片,故不解析这两份名单(省请求);频道名单恒需要
  const allowedIndex = useCatalogIndex(draft?.allowedMediaIds ?? emptyIds, VOD_ENABLED);
  const blockedIndex = useCatalogIndex(draft?.blockedMediaIds ?? emptyIds, VOD_ENABLED);
  const channelIndex = useCatalogIndex(draft?.allowedChannelIds ?? emptyIds);

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  // 保存(等级/名单):常规操作免当次密码(013/ADR-0017)+ CAS;成功后失效策略键
  // 以服务端真值回填。请求体与成功清理共用同一份「提交快照」(vars.values),
  // 保证二者永远一致,不在回调里重读可能已变化的渲染期 draft。
  const savePolicy = useAppMutation({
    domain: 'settings',
    feedback: 'confirmed',
    mutationFn: (vars: { action: 'policy' | 'lists'; values: PolicyDraftOverrides }) => {
      if (policy === null) {
        return Promise.reject(new Error('no policy'));
      }
      const values = vars.values;
      return vars.action === 'policy'
        ? privateFetch<PolicyDto>(`/settings/profiles/${profileId}/policy`, {
            method: 'PUT',
            body: {
              expectedVersion: policy.version,
              policy: { maxContentLevel: values.maxContentLevel, allowUnrated: values.allowUnrated },
            },
          })
        : privateFetch<PolicyDto>(`/settings/profiles/${profileId}/policy/lists`, {
            method: 'PUT',
            body: {
              expectedVersion: policy.version,
              allowedMediaIds: values.allowedMediaIds,
              blockedMediaIds: values.blockedMediaIds,
              allowedChannelIds: values.allowedChannelIds,
            },
          });
    },
    invalidate: [queryKeys.settings.policy()],
  });

  // 保存进行中冻结全部编辑控件(等级方卡 / UR / 名单移除 / 打开目录选择器),
  // 上层同时经 onSavingChange 禁用头像栏:请求期间不接受任何新编辑,成功后按
  // 提交快照清理覆盖层就不会吞掉「请求之后才发生」的修改。
  // `submitting` 是本地同步标记:onSavingChange 走 effect 上报有一帧延迟,
  // 仅靠它会让「点保存的同一帧内再点一下」漏进草稿。
  const [submitting, setSubmitting] = useState(false);
  const savePending = submitting || savePolicy.isPending;

  const setField = (key: keyof PolicyDraftOverrides, value: PolicyDraftOverrides[keyof PolicyDraftOverrides]): void => {
    if (savePending) {
      return; // 保存在途:拒绝任何编辑(控件已禁用,此处为兜底)
    }
    setOverrides((current: PolicyDraftOverrides) => ({ ...current, [key]: value }));
  };

  /** 合并新选中 id(去重 + 保留既有顺序,新增按服务端返回顺序追加) */
  const mergeIds = (key: 'allowedMediaIds' | 'blockedMediaIds' | 'allowedChannelIds', ids: string[]): void => {
    if (draft === null || savePending) {
      return;
    }
    const merged = [...draft[key]];
    for (const id of ids) {
      if (!merged.includes(id)) {
        merged.push(id);
      }
    }
    setField(key, merged);
  };

  const removeId = (key: 'allowedMediaIds' | 'blockedMediaIds' | 'allowedChannelIds', id: string): void => {
    if (draft === null || savePending) {
      return;
    }
    setField(
      key,
      draft[key].filter((current) => current !== id),
    );
  };

  // 上报到上层(头像栏禁用):本地同步标记与 mutation 状态取并集,
  // 避免「点击保存 → effect 尚未执行」这一帧仍允许切换档案
  useEffect(() => {
    onSavingChange(savePending);
  }, [savePending, onSavingChange]);

  /** 覆盖值是否仍等于提交快照(数组按元素比较):只清理本次真正提交的那一份 */
  const stillMatchesSubmission = (current: unknown, submitted: unknown): boolean => {
    if (Array.isArray(current) && Array.isArray(submitted)) {
      return current.length === submitted.length && current.every((value, index) => value === submitted[index]);
    }
    return current === submitted;
  };

  /**
   * 按提交快照回退覆盖层:成功或冲突时,仅删除「仍等于提交值」的键。
   * 请求在途期间若有延迟编辑落到同一字段(控件已冻结,正常不会发生),
   * 保留其新值而不是连带清除,避免吞掉用户修改。
   */
  const revertSubmittedOverrides = (action: 'policy' | 'lists', submitted: PolicyDraftOverrides): void => {
    const keys: ReadonlyArray<keyof PolicyDraftOverrides> =
      action === 'policy' ? ['maxContentLevel', 'allowUnrated'] : LIST_OVERRIDE_KEYS;
    setOverrides((current: PolicyDraftOverrides) => {
      const next: PolicyDraftOverrides = { ...current };
      for (const key of keys) {
        if (next[key] !== undefined && stillMatchesSubmission(next[key], submitted[key])) {
          delete next[key];
        }
      }
      return next;
    });
  };

  const save = (action: 'policy' | 'lists'): void => {
    if (draft === null || savePending) {
      return;
    }
    // 提交即关闭选择器并同步锁定控件:onSavingChange 经 effect 上报有一帧延迟,
    // 直接以本地 submission 状态兜住「点击保存的同一帧内再点改名/切换」
    setPicker(null);
    setSubmitting(true);
    // 提交快照:请求体与成功清理的唯一依据(冻结当前草稿值)
    const values: PolicyDraftOverrides =
      action === 'policy'
        ? { maxContentLevel: draft.maxContentLevel, allowUnrated: draft.allowUnrated }
        : {
            allowedMediaIds: draft.allowedMediaIds,
            blockedMediaIds: draft.blockedMediaIds,
            allowedChannelIds: draft.allowedChannelIds,
          };
    void savePolicy
      .mutateAsync({ action, values })
      .then(() => {
        // 只清理本次成功保存对应的草稿;另一保存动作的未保存编辑保留
        revertSubmittedOverrides(action, values);
        toast.success(action === 'policy' ? '等级与未评级设置已保存' : '名单已整体替换保存');
      })
      .catch((cause: unknown) => {
        const kind = classifySettingsWriteError(cause);
        if (kind === 'access-lost') {
          access.handleAccessLost();
          return;
        }
        if (kind === 'conflict') {
          // 409:提示冲突;失效已触发服务端现值重读,对应草稿复位(原 loadPolicy 整体替换语义)
          toast.error('策略已被其他操作修改(版本冲突):已重新读取服务端现值,请基于现值显式重试。');
          revertSubmittedOverrides(action, values);
          return;
        }
        // 其余拒绝(校验等)由 useAppMutation onError 统一经 toast 呈现
      })
      .finally(() => {
        setSubmitting(false);
      });
  };

  return (
    <>
      {policyQuery.isPending ? <LoadingSpinner label="正在读取策略…" /> : null}
      {policyQuery.isError ? (
        <RetryableAlert
          title="读取失败"
          description={formatApiError(policyQuery.error)}
          onRetry={() => void policyQuery.refetch()}
        />
      ) : null}
      {draft !== null && policy !== null ? (
        <div className="flex w-full flex-col gap-6" data-testid="policy-editor">
          <Card className="w-full gap-3 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
            <CardHeader className="px-5 pb-3 pt-5">
              <CardTitle role="heading" aria-level={3} className="text-sm leading-6">内容等级</CardTitle>
              <CardDescription>按该成员的年龄选择上限;选中等级会累计包含更低等级</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 px-5 pb-5 pt-1">
              <div className="flex flex-wrap items-stretch gap-2" role="group" aria-label="最高内容等级">
                {levelCardsOf(draft.maxContentLevel, policy.maxContentLevel).map((level) => {
                  const selected = level === draft.maxContentLevel;
                  const cumulative = level <= draft.maxContentLevel;
                  return (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={selected}
                      disabled={savePending}
                      data-testid={`policy-level-${level}`}
                      data-selected={selected ? 'true' : undefined}
                      data-cumulative={cumulative ? 'true' : 'false'}
                      className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-center transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60 ${
                        selected
                          ? 'border-2 border-accent bg-accent/15 text-foreground'
                          : cumulative
                            ? 'border-border bg-accent/5 text-foreground'
                            : 'border-border/60 bg-surface text-muted hover:bg-foreground/[0.04]'
                      }`}
                      onClick={() => setField('maxContentLevel', level)}
                    >
                      <span className="text-base font-semibold leading-5">
                        {LEVELS.includes(level) ? levelLabel(level) : `自定义(${level})`}
                      </span>
                      <span className="text-2xs leading-3 text-muted">{levelHint(level)}</span>
                    </button>
                  );
                })}
                <div className="flex h-20 w-40 shrink-0 flex-col justify-center gap-1 rounded-xl border border-border/60 bg-surface px-3">
                  {/* shadcn Switch 是独立定宽轨道,可见标签作 htmlFor 兄弟节点:
                      点击轨道或标签均可切换(同一 input),aria-label 提供无障碍名称 */}
                  <div className="flex items-center gap-3">
                    <Switch
                      id="policy-allow-unrated"
                      isSelected={draft.allowUnrated}
                      isDisabled={savePending}
                      onChange={(selected) => setField('allowUnrated', selected)}
                      aria-label="允许未评级内容(UR)"
                    />
                    <Label htmlFor="policy-allow-unrated" className="text-sm">未评级(UR)</Label>
                  </div>
                  <span className="text-2xs leading-3 text-muted">无分级内容单独放行</span>
                </div>
              </div>
              <Button
                variant="default"
                size="sm"
                className="self-start"
                isDisabled={savePending}
                onPress={() => {
                  save('policy');
                }}
                data-testid="policy-save-level"
              >
                保存等级设置
              </Button>
            </CardContent>
          </Card>

          <ChannelWhitelistCard
            ids={draft.allowedChannelIds}
            byId={channelIndex.byId}
            profileType={profile.type}
            isDisabled={savePending}
            onAdd={() => setPicker('channel')}
            onRemove={(id) => removeId('allowedChannelIds', id)}
          />

          {/* 媒体允许/禁止名单只对点播资源有意义:VOD_ENABLED 关闭时隐藏编辑器,
              保存名单仍原样回传服务端现值(整体替换语义下不清空既有名单)。 */}
          {VOD_ENABLED ? (
            <>
              <MediaGroupCard
                title="电视剧允许名单"
                description="按剧集添加,保存后整组写入媒体允许名单"
                type="series"
                ids={draft.allowedMediaIds}
                byId={allowedIndex.byId}
                isDisabled={savePending}
                onAdd={() => setPicker('allowed-series')}
                onRemove={(id) => removeId('allowedMediaIds', id)}
              />
              <MediaGroupCard
                title="电影允许名单"
                description="按电影添加,与电视剧同用媒体允许名单"
                type="movie"
                ids={draft.allowedMediaIds}
                byId={allowedIndex.byId}
                isDisabled={savePending}
                onAdd={() => setPicker('allowed-movie')}
                onRemove={(id) => removeId('allowedMediaIds', id)}
              />
              <MediaIdListCard
                title="其他允许条目"
                description="其他类型或当前无法解析的允许条目;可逐条移除"
                ids={draft.allowedMediaIds}
                byId={allowedIndex.byId}
                excludedTypes={['series', 'movie']}
                isDisabled={savePending}
                onRemove={(id) => removeId('allowedMediaIds', id)}
              />
              <MediaIdListCard
                title="禁止名单"
                description="禁止优先于允许;可添加任意类型媒体"
                ids={draft.blockedMediaIds}
                byId={blockedIndex.byId}
                emptyHint="未被禁止的媒体按等级与允许名单判定"
                isDisabled={savePending}
                onAdd={() => setPicker('blocked')}
                onRemove={(id) => removeId('blockedMediaIds', id)}
              />
            </>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-muted">保存时整体替换现有名单;若该成员的策略刚被其他操作修改,将提示您重新保存。</p>
            <Button
              variant="default"
              size="sm"
              isDisabled={savePending}
              onPress={() => {
                save('lists');
              }}
              data-testid="policy-save-lists"
            >
              保存名单
            </Button>
          </div>

          <CatalogPickerModal
            open={picker === 'channel'}
            title="添加频道到白名单"
            type="channel"
            onClose={() => setPicker(null)}
            onConfirm={(ids) => {
              mergeIds('allowedChannelIds', ids);
              setPicker(null);
            }}
          />
          <CatalogPickerModal
            open={picker === 'allowed-series'}
            title="添加电视剧到允许名单"
            type="series"
            onClose={() => setPicker(null)}
            onConfirm={(ids) => {
              mergeIds('allowedMediaIds', ids);
              setPicker(null);
            }}
          />
          <CatalogPickerModal
            open={picker === 'allowed-movie'}
            title="添加电影到允许名单"
            type="movie"
            onClose={() => setPicker(null)}
            onConfirm={(ids) => {
              mergeIds('allowedMediaIds', ids);
              setPicker(null);
            }}
          />
          <CatalogPickerModal
            open={picker === 'blocked'}
            title="添加媒体到禁止名单"
            onClose={() => setPicker(null)}
            onConfirm={(ids) => {
              mergeIds('blockedMediaIds', ids);
              setPicker(null);
            }}
          />
        </div>
      ) : null}
    </>
  );
}

/** 台标小图:加载失败回退首字(不渲染裂图) */
function MediaThumb({ url, title }: { url: string | null; title: string }): ReactNode {
  const [failed, setFailed] = useState(false);
  if (url === null || failed) {
    return (
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-default-soft text-xs font-semibold text-default-soft-foreground"
      >
        {title.trim().slice(0, 1) || '?'}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      className="size-8 shrink-0 rounded-lg object-contain"
      onError={() => setFailed(true)}
    />
  );
}

function ChannelWhitelistCard({
  ids,
  byId,
  profileType,
  isDisabled = false,
  onAdd,
  onRemove,
}: {
  ids: string[];
  /** 由编辑器统一解析的目录映射(避免各卡片重复请求) */
  byId: ReadonlyMap<string, CandidateDto>;
  profileType: 'adult' | 'child';
  /** 保存在途时冻结增删,避免成功清理覆盖层吞掉请求后的编辑 */
  isDisabled?: boolean;
  onAdd: () => void;
  onRemove: (id: string) => void;
}): ReactNode {
  return (
    <Card className="w-full gap-3 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 px-5 pb-3 pt-5">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle role="heading" aria-level={3} className="text-sm leading-6">频道白名单</CardTitle>
          <CardDescription>
            {profileType === 'child'
              ? '儿童档案仅能观看名单内频道;空名单表示全部频道不可访问'
              : '仅儿童档案按此名单限制频道;成人档案不受名单限制'}
          </CardDescription>
        </div>
        <Button variant="secondary" size="sm" isDisabled={isDisabled} onPress={onAdd} data-testid="policy-add-channel">
          <Plus aria-hidden="true" className="size-4" />
          添加频道
        </Button>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-1">
        {ids.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted" data-testid="policy-channel-empty">
            {profileType === 'child' ? '名单为空:该成员当前无法观看任何频道' : '名单为空:成人档案不受频道名单限制'}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border/60" data-testid="policy-channel-list">
            {ids.map((id) => {
              const media = byId.get(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2">
                  <MediaThumb url={media?.logoUrl ?? null} title={media?.title ?? id} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-foreground">
                      {media?.title ?? '未解析的频道'}
                    </span>
                    <span className="truncate text-xs text-muted">{id}</span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger/85 hover:text-danger"
                    isDisabled={isDisabled}
                    aria-label={`移除 ${media?.title ?? id}`}
                    onPress={() => onRemove(id)}
                    data-testid={`policy-remove-channel-${id}`}
                  >
                    <X aria-hidden="true" className="size-4" />
                    移除
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** 点播分组(电视剧/电影):同用 allowedMediaIds,每个成员按各自类型添加 */
function MediaGroupCard({
  title,
  description,
  type,
  ids,
  byId,
  isDisabled = false,
  onAdd,
  onRemove,
}: {
  title: string;
  description: string;
  type: 'series' | 'movie';
  ids: string[];
  /** 由编辑器统一解析的目录映射(避免各卡片重复请求) */
  byId: ReadonlyMap<string, CandidateDto>;
  /** 保存在途时冻结增删,避免成功清理覆盖层吞掉请求后的编辑 */
  isDisabled?: boolean;
  onAdd: () => void;
  onRemove: (id: string) => void;
}): ReactNode {
  const items = ids
    .map((id) => byId.get(id))
    .filter((item): item is CandidateDto => item !== undefined && item.type === type);
  return (
    <Card className="w-full gap-3 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 px-5 pb-3 pt-5">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle role="heading" aria-level={3} className="text-sm leading-6">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Button variant="secondary" size="sm" isDisabled={isDisabled} onPress={onAdd} data-testid={`policy-add-${type}`}>
          <Plus aria-hidden="true" className="size-4" />
          添加
        </Button>
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-1">
        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-sm text-muted">
            尚未添加{type === 'series' ? '电视剧' : '电影'}
          </p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3" data-testid={`policy-media-group-${type}`}>
            {items.map((item) => (
              <li key={item.id} className="flex flex-col overflow-hidden rounded-xl border border-border/60 bg-surface">
                <div className="relative aspect-[2/3] w-full bg-surface-secondary">
                  {item.poster !== null ? (
                    <img
                      src={`/api/public/vod/posters/${encodeURIComponent(item.poster)}`}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <span className="flex size-full items-center justify-center text-xs text-muted">无海报</span>
                  )}
                </div>
                <div className="flex flex-col gap-1 p-2">
                  <span className="truncate text-xs font-medium text-foreground" title={item.title}>
                    {item.title}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start text-danger/85 hover:text-danger"
                    isDisabled={isDisabled}
                    onPress={() => onRemove(item.id)}
                    aria-label={`移除 ${item.title}`}
                    data-testid={`policy-remove-media-${item.id}`}
                  >
                    移除
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** 其他允许条目 / 禁止名单:逐条 ID 管理(无法解析时按 ID 展示,允许用户保留或移除) */
function MediaIdListCard({
  title,
  description,
  ids,
  byId,
  excludedTypes = [],
  emptyHint = '名单为空',
  isDisabled = false,
  onAdd,
  onRemove,
}: {
  title: string;
  description: string;
  ids: string[];
  /** 由编辑器统一解析的目录映射(避免各卡片重复请求) */
  byId: ReadonlyMap<string, CandidateDto>;
  excludedTypes?: ReadonlyArray<CandidateDto['type']>;
  emptyHint?: string;
  /** 保存在途时冻结增删,避免成功清理覆盖层吞掉请求后的编辑 */
  isDisabled?: boolean;
  onAdd?: () => void;
  onRemove: (id: string) => void;
}): ReactNode {
  const visibleIds = ids.filter((id) => {
    const media = byId.get(id);
    return media === undefined || !excludedTypes.includes(media.type);
  });
  return (
    <Card className="w-full gap-3 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 px-5 pb-3 pt-5">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle role="heading" aria-level={3} className="text-sm leading-6">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {onAdd !== undefined ? (
          <Button variant="secondary" size="sm" isDisabled={isDisabled} onPress={onAdd} data-testid="policy-add-blocked">
            <Plus aria-hidden="true" className="size-4" />
            添加
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="px-5 pb-5 pt-1">
        {visibleIds.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-sm text-muted">{emptyHint}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border/60">
            {visibleIds.map((id) => {
              const media = byId.get(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2">
                  <MediaThumb url={media?.logoUrl ?? null} title={media?.title ?? id} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-foreground">{media?.title ?? '未解析的条目'}</span>
                    <span className="truncate text-xs text-muted">
                      {media === undefined ? id : `${id} · ${media.type}`}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger/85 hover:text-danger"
                    isDisabled={isDisabled}
                    aria-label={`移除 ${media?.title ?? id}`}
                    onPress={() => onRemove(id)}
                  >
                    移除
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** 兼容既有引用(测试仅导入页面组件;保留导出以稳定模块形状) */
export { LEVELS };