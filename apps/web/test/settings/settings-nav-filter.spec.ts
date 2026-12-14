import { describe, expect, it } from 'vitest';
import {
  getVisibleSettingsGroups,
  SETTINGS_MODULES,
  type SettingsModuleGroupView,
} from '../../src/features/settings/settings-modules';
import { PERSONAL_PREFS_ENABLED, VOD_ENABLED } from '../../src/shared/feature-flags';

/**
 * 入口收敛演进: profile(我的档案) 仍注册于 SETTINGS_MODULES(路由/面包屑),
 * 但 inNav=false 不进侧栏导航 —— 入口在顶栏身份菜单(头像 → 我的档案)。
 * 设置菜单拆分演进: 家庭管理组内原「sources(来源管理) + epg(EPG 管理)」重组为
 * 「iptv(IPTV 管理) + sources(NAS/点播)」,组内顺序 iptv → sources → profiles →
 * policy → devices → general,模块总数仍 10(侧栏导航仍 9 项)。
 */
describe('T008 · 设置导航可见性过滤 (getVisibleSettingsGroups)', () => {
  it('普通成员 (isMainProfile === false) 仅返回个人偏好分组；个人偏好隐藏时没有可用导航分组', () => {
    const groups: readonly SettingsModuleGroupView[] = getVisibleSettingsGroups(false);

    if (!PERSONAL_PREFS_ENABLED) {
      // v1 暂未接入播放/主题偏好:个人偏好两项都隐藏 → 普通成员无可用设置分组
      expect(groups).toHaveLength(0);
      return;
    }

    // 仅返回 1 个分组 (个人偏好)
    expect(groups).toHaveLength(1);

    const personalGroup = groups[0]!;
    expect(personalGroup.key).toBe('personal');
    expect(personalGroup.scope).toBe('personal');
    expect(personalGroup.label).toBe('个人偏好');

    // 模块列表断言: 包含 playback, appearance;profile(inNav=false) 不再进导航
    const moduleKeys = personalGroup.modules.map((m) => m.key);
    expect(moduleKeys).toEqual(['playback', 'appearance']);

    // 确保所有模块的 scope 均为 personal
    for (const mod of personalGroup.modules) {
      expect(mod.scope).toBe('personal');
      expect(mod.path).toMatch(/^\/settings\//);
      expect(mod.title.length).toBeGreaterThan(0);
    }

    // 负向断言：绝不泄漏任何内容与来源、家庭与成员或账号与安全模块
    const forbiddenKeys = ['iptv', 'sources', 'governance', 'profiles', 'policy', 'general', 'account', 'devices'];
    for (const forbidden of forbiddenKeys) {
      expect(moduleKeys).not.toContain(forbidden);
    }
  });

  it('主管理员 (isMainProfile === true) 返回可见分组;个人偏好关闭时剩内容与来源、家庭与成员、账号与安全三组', () => {
    const groups: readonly SettingsModuleGroupView[] = getVisibleSettingsGroups(true);

    // 个人偏好在 v1 隐藏时不出现(空分组被过滤)
    expect(groups).toHaveLength(PERSONAL_PREFS_ENABLED ? 4 : 3);

    const groupKeys = groups.map((g) => g.key);
    expect(groupKeys).toEqual(
      PERSONAL_PREFS_ENABLED ? ['personal', 'content', 'household', 'system'] : ['content', 'household', 'system'],
    );

    const groupScopes = groups.map((g) => g.scope);
    expect(groupScopes).toEqual(
      PERSONAL_PREFS_ENABLED
        ? ['personal', 'household_admin', 'household_admin', 'system_admin']
        : ['household_admin', 'household_admin', 'system_admin'],
    );

    // 个人偏好分组检查(profile 仅注册路由,inNav=false 不进导航视图)
    if (PERSONAL_PREFS_ENABLED) {
      const personalGroup = groups.find((g) => g.key === 'personal')!;
      expect(personalGroup.modules.map((m) => m.key)).toEqual(['playback', 'appearance']);
    } else {
      expect(groups.some((g) => g.key === 'personal')).toBe(false);
    }

    // 内容与来源分组检查:IPTV 管理 + NAS/点播 + 数据治理
    const contentGroup = groups.find((g) => g.key === 'content')!;
    expect(contentGroup.label).toBe('内容与来源');
    expect(contentGroup.modules.map((m) => m.key)).toEqual(
      VOD_ENABLED ? ['iptv', 'sources', 'governance'] : ['iptv', 'governance'],
    );
    for (const mod of contentGroup.modules) {
      expect(mod.scope).toBe('household_admin');
    }

    // 家庭与成员分组检查:成员管理 + 内容策略 + 家庭设置
    const householdGroup = groups.find((g) => g.key === 'household')!;
    expect(householdGroup.label).toBe('家庭与成员');
    expect(householdGroup.modules.map((m) => m.key)).toEqual(['profiles', 'policy', 'general']);
    for (const mod of householdGroup.modules) {
      expect(mod.scope).toBe('household_admin');
    }

    // 账号与安全分组检查:账号信息 + 设备管理
    const systemGroup = groups.find((g) => g.key === 'system')!;
    expect(systemGroup.label).toBe('账号与安全');
    expect(systemGroup.modules.map((m) => m.key)).toEqual(['account', 'devices']);
    expect(systemGroup.modules.find((m) => m.key === 'account')?.scope).toBe('system_admin');
    expect(systemGroup.modules.find((m) => m.key === 'devices')?.scope).toBe('household_admin');
  });

  it('支持传入对象参数 { isMainProfile: boolean }', () => {
    const memberGroups = getVisibleSettingsGroups({ isMainProfile: false });
    const adminGroups = getVisibleSettingsGroups({ isMainProfile: true });

    if (PERSONAL_PREFS_ENABLED) {
      expect(memberGroups).toHaveLength(1);
      expect(memberGroups[0]!.key).toBe('personal');
      expect(memberGroups[0]!.modules.map((m) => m.key)).toEqual(['playback', 'appearance']);
      expect(adminGroups).toHaveLength(4);
      expect(adminGroups.map((g) => g.key)).toEqual(['personal', 'content', 'household', 'system']);
    } else {
      expect(memberGroups).toHaveLength(0);
      expect(adminGroups.map((g) => g.key)).toEqual(['content', 'household', 'system']);
    }
  });

  it('模块全量注册表契约一致性校验', () => {
    expect(SETTINGS_MODULES.length).toBe(11);
    for (const mod of SETTINGS_MODULES) {
      expect(['personal', 'household_admin', 'system_admin']).toContain(mod.scope);
      expect(mod.path).toBe(`/settings/${mod.key}`);
      expect(mod.id).toBe(mod.key);
      expect(mod.component).toBeDefined();
    }
  });

  it('profile(我的档案) 仍注册于注册表(inNav=false):路由/面包屑可解析,但不出现在任何导航视图', () => {
    const profile = SETTINGS_MODULES.find((mod) => mod.key === 'profile');
    expect(profile).toBeDefined();
    expect(profile!.inNav).toBe(false);
    expect(profile!.path).toBe('/settings/profile');
    // 全角色导航视图中均无 profile,路由仍可达由 routes.tsx 注册
    for (const group of getVisibleSettingsGroups(true)) {
      expect(group.modules.map((m) => m.key)).not.toContain('profile');
    }
    for (const group of getVisibleSettingsGroups(false)) {
      expect(group.modules.map((m) => m.key)).not.toContain('profile');
    }
  });
});
