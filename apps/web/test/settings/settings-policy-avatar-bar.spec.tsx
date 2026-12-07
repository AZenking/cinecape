import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { UnsavedGuardProvider } from '../../src/features/settings/shared/unsaved-guard';
import { SettingsPolicyPage } from '../../src/features/settings/settings-policy-page';
import {
  AVATAR_BAR_ITEM_WIDTH_CLASS,
  avatarBarCenterScrollLeft,
  ProfileAvatarBar,
  type AvatarBarProfile,
} from '../../src/features/profiles/profile-avatar-bar';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import { AppToastRegion } from '../../src/shared/ui';
import type { PolicyDto, ProfileSummary } from '../../src/features/settings/shared/settings-api';

/**
 * 内容策略页演进(头像栏 + 年龄方卡 + 白名单卡 + 点播区门控):
 * - 头像栏首/末项选中都能精确居中(纯函数 + 滚动调用双证);
 * - 脏草稿切换成员必须经 useUnsavedGuard.confirmDiscard 确认,取消则留在原成员;
 *   切换后新成员以 isPending 硬请求起始,绝不闪上一档案的缓存策略;
 * - 等级方卡累计高亮与单选语义;自定义值按数值插入;未评级(UR)独立开关;
 * - 频道白名单卡展示名称与移除、空名单按档案类型给子提示;目录选择器去重合并;
 * - VOD_ENABLED 关闭:隐藏海报分组与允许/禁止编辑器,但保存名单仍原样回传服务端
 *   现值(允许/禁止名单不丢失)。
 */

// 这组用例覆盖关闭点播入口时的策略兼容行为。
vi.mock('../../src/shared/feature-flags', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/shared/feature-flags')>(),
  VOD_ENABLED: false,
}));

interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

let fetchCalls: FetchCall[] = [];
let policyRequests: string[] = [];
/** 每个档案的策略(可被用例改写) */
let policies = new Map<string, PolicyDto>();
/** 保存请求的人为闸门:非 null 时 PUT 挂起直到 release(),用于验证「请求在途」行为 */
let putGate: { promise: Promise<void>; release: () => void } | null = null;

/** 让下一次(及之后)的 PUT 挂起;返回释放函数 */
function holdPolicyPuts(): () => void {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  putGate = { promise, release };
  return () => {
    putGate = null;
    release();
  };
}

const MAIN: ProfileSummary = {
  id: 'p-main',
  name: '主档案',
  avatar: 'preset:bird',
  type: 'adult',
  isDefault: true,
  isMain: true,
  pinProtected: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 2,
};

const KID: ProfileSummary = {
  id: 'p-kid',
  name: '小孩',
  avatar: null,
  type: 'child',
  isDefault: false,
  isMain: false,
  pinProtected: false,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 1,
};

function policyOf(profileId: string): PolicyDto {
  return {
    profileId,
    maxContentLevel: 0,
    allowUnrated: false,
    allowedMediaIds: [],
    blockedMediaIds: [],
    allowedChannelIds: [],
    version: 7,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function installFetchMock(): void {
  fetchCalls = [];
  policyRequests = [];
  putGate = null;
  policies = new Map([
    [MAIN.id, policyOf(MAIN.id)],
    [KID.id, policyOf(KID.id)],
  ]);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), 'http://localhost:3000');
      const path = url.pathname;
      const method = (init?.method ?? 'GET').toUpperCase();
      let body: unknown;
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }
      fetchCalls.push({ method, path, body });

      if (path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (path === '/api/settings/profiles' && method === 'GET') {
        return jsonResponse([MAIN, KID]);
      }
      const policyMatch = /^\/api\/settings\/profiles\/([^/]+)\/policy$/.exec(path);
      if (policyMatch !== null) {
        const profileId = policyMatch[1]!;
        if (method === 'GET') {
          policyRequests.push(profileId);
          return jsonResponse(policies.get(profileId) ?? policyOf(profileId));
        }
        if (method === 'PUT') {
          // 人为延迟:验证「请求在途」时编辑控件被冻结、成功清理不吞后续编辑
          if (putGate !== null) {
            await putGate.promise;
          }
          const next = {
            ...(policies.get(profileId) ?? policyOf(profileId)),
            ...(body as { policy?: Partial<PolicyDto> }).policy,
            version: 8,
          } as PolicyDto;
          policies.set(profileId, next);
          return jsonResponse(next);
        }
      }
      const listsMatch = /^\/api\/settings\/profiles\/([^/]+)\/policy\/lists$/.exec(path);
      if (listsMatch !== null && method === 'PUT') {
        if (putGate !== null) {
          await putGate.promise;
        }
        const profileId = listsMatch[1]!;
        const previous = policies.get(profileId) ?? policyOf(profileId);
        const next: PolicyDto = {
          ...previous,
          ...(body as Partial<PolicyDto>),
          version: 8,
        };
        policies.set(profileId, next);
        return jsonResponse(next);
      }
      if (path === '/api/settings/catalog/candidates/query' && method === 'POST') {
        const query = body as { ids?: string[]; type?: string; q?: string };
        const catalog = [
          { id: 'ch-cctv1', type: 'channel', title: 'CCTV-1 综合', logoUrl: null },
          { id: 'ch-cctv6', type: 'channel', title: 'CCTV-6 电影', logoUrl: null },
          { id: 'series-1', type: 'series', title: '纪录片系列', poster: null },
          { id: 'movie-1', type: 'movie', title: '动画电影', poster: null },
        ];
        const matched = catalog.filter((item) => {
          if (query.ids !== undefined && !query.ids.includes(item.id)) {
            return false;
          }
          if (query.type !== undefined && item.type !== query.type) {
            return false;
          }
          if (query.q !== undefined && !item.title.includes(query.q)) {
            return false;
          }
          return true;
        });
        return jsonResponse({
          items: matched.map((item) => ({
            description: null,
            contentLevel: null,
            poster: null,
            version: 1,
            available: true,
            visible: true,
            ...item,
          })),
          total: matched.length,
          counts: { all: matched.length, visible: matched.length, hidden: 0 },
          page: 1,
          pageSize: 100,
        });
      }
      return jsonResponse({});
    }),
  );
}

function renderPage(): void {
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/policy']}>
      <QueryClientProvider client={appQueryClient}>
        <AppToastRegion />
        <SettingsAccessProvider>
          <UnsavedGuardProvider>
            <Routes>
              <Route path="/settings/policy" element={<SettingsPolicyPage />} />
            </Routes>
          </UnsavedGuardProvider>
        </SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('头像栏居中与切换隔离', () => {
  const profiles: AvatarBarProfile[] = [
    { id: 'a', name: '甲', avatar: null, type: 'adult', isMain: true, status: 'active' },
    { id: 'b', name: '乙', avatar: null, type: 'adult', isMain: false, status: 'active' },
    { id: 'c', name: '丙', avatar: null, type: 'child', isMain: false, status: 'disabled' },
  ];

  it('首项选中:目标滚动为 0(左侧垫片即居中)', () => {
    expect(
      avatarBarCenterScrollLeft({ itemOffsetLeft: 100, itemWidth: 96, viewportWidth: 800 }),
    ).toBe(0);
  });

  it('中间项选中:scrollLeft 使头像中心对齐全宽中心', () => {
    // 第 2 项 offsetLeft = 100 + 96 + 16(gap) = 212,视口 400(半屏 200)
    expect(avatarBarCenterScrollLeft({ itemOffsetLeft: 212, itemWidth: 96, viewportWidth: 400 })).toBe(60);
  });

  it('末项选中:目标为「offset + 半宽 - 半屏」,右侧垫片保证可滚动到该值', () => {
    // 第 3 项 offsetLeft = 100 + (96+16)*2 = 324,视口 400
    expect(avatarBarCenterScrollLeft({ itemOffsetLeft: 324, itemWidth: 96, viewportWidth: 400 })).toBe(172);
    // 视口更宽(800)时目标为负 → 钳制为 0(不越过左边界)
    expect(avatarBarCenterScrollLeft({ itemOffsetLeft: 324, itemWidth: 96, viewportWidth: 800 })).toBe(0);
  });

  it('容器统一左右垫片 + 固定单项宽度,选中项变化不改列表顺序', async () => {
    const onSelect = vi.fn();
    render(
      <ProfileAvatarBar profiles={profiles} selectedId="b" onSelect={onSelect} ariaLabel="选择档案" />,
    );
    const list = screen.getByTestId('profile-list');
    expect(list).toHaveClass('px-[calc(50%-3rem)]');
    const buttons = within(list).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['甲 · 主档案', '乙', '丙 · 已停用']);
    for (const button of buttons) {
      expect(button).toHaveClass(AVATAR_BAR_ITEM_WIDTH_CLASS);
    }
    // 选中项更大,其余保持小号
    expect(buttons[1]!.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-20');
    expect(buttons[0]!.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-10');
    // 滚动只浏览:触发 scroll 事件不产生选中
    list.dispatchEvent(new Event('scroll'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('键盘:←/→ 只移动焦点,Enter 才切换;滚动容器本身不写选中', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ProfileAvatarBar profiles={profiles} selectedId="a" onSelect={onSelect} ariaLabel="选择档案" />,
    );
    const list = screen.getByTestId('profile-list');
    const buttons = within(list).getAllByRole('button');
    buttons[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(buttons[1]).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
    await user.keyboard('{End}');
    expect(buttons[2]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('c');
  });

  it('保存/切换在途时禁用头像栏,点击不产生切换', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ProfileAvatarBar profiles={profiles} selectedId="a" onSelect={onSelect} isDisabled ariaLabel="选择档案" />,
    );
    const target = screen.getByTestId('avatar-bar-b');
    expect(target).toBeDisabled();
    await user.click(target);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('内容策略页:等级方卡 / 未评级 / 白名单 / 点播门控', () => {
  beforeEach(() => {
    installFetchMock();
  });

  it('等级方卡:预设 5 档,单选语义 + 累计高亮;点 12 高亮 0/6/12,再点 6 回退', async () => {
    const user = userEvent.setup();
    renderPage();
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    expect(within(group).getAllByRole('button').filter((button) => button.dataset.testid?.startsWith('policy-level-'))).toHaveLength(5);

    await user.click(within(group).getByTestId('policy-level-12'));
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('data-cumulative', 'true');
    expect(within(group).getByTestId('policy-level-6')).toHaveAttribute('data-cumulative', 'true');
    expect(within(group).getByTestId('policy-level-15')).toHaveAttribute('data-cumulative', 'false');
    // 单选:只有 12 aria-pressed
    expect(
      within(group)
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.dataset.testid),
    ).toEqual(['policy-level-12']);

    await user.click(within(group).getByTestId('policy-level-6'));
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('data-cumulative', 'false');
  });

  it('自定义等级值按数值插入方卡(不丢失、不打乱顺序)', async () => {
    policies.set(MAIN.id, { ...policyOf(MAIN.id), maxContentLevel: 9 });
    renderPage();
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    await waitFor(() => expect(within(group).getByTestId('policy-level-9')).toBeVisible());
    expect(within(group).getByTestId('policy-level-9')).toHaveAttribute('aria-pressed', 'true');
    // 数值插入于 6 与 12 之间
    const order = within(group)
      .getAllByRole('button')
      .map((button) => button.dataset.testid)
      .filter((id) => id?.startsWith('policy-level-'));
    expect(order).toEqual([
      'policy-level-0',
      'policy-level-6',
      'policy-level-9',
      'policy-level-12',
      'policy-level-15',
      'policy-level-18',
    ]);
  });

  it('点预设后自定义卡仍留在同一草稿内可点回;保存成功(服务端值更新)后才消失', async () => {
    const user = userEvent.setup();
    policies.set(MAIN.id, { ...policyOf(MAIN.id), maxContentLevel: 9 });
    renderPage();
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    await waitFor(() => expect(within(group).getByTestId('policy-level-9')).toBeVisible());

    // 点预设 12:自定义 9 的卡不得立即消失
    await user.click(within(group).getByTestId('policy-level-12'));
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByTestId('policy-level-9')).toBeVisible();
    expect(within(group).getByTestId('policy-level-9')).toHaveAttribute('aria-pressed', 'false');

    // 同一草稿内点回自定义 9
    await user.click(within(group).getByTestId('policy-level-9'));
    expect(within(group).getByTestId('policy-level-9')).toHaveAttribute('aria-pressed', 'true');

    // 保存预设 12 → 服务端值变 12,自定义 9 的卡才消失
    await user.click(within(group).getByTestId('policy-level-12'));
    await user.click(screen.getByTestId('policy-save-level'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(put!.body).toMatchObject({ policy: { maxContentLevel: 12 } });
    });
    // 保存成功后以服务端真值回填:预设集合 → 自定义卡消失
    await waitFor(() => expect(within(group).queryByTestId('policy-level-9')).toBeNull());
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
  });

  it('未评级(UR)为独立开关,与等级方卡同排;保存等级只提交等级+UR', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');
    const ur = await screen.findByLabelText('允许未评级内容(UR)');
    expect(ur).not.toBeChecked();
    await user.click(ur);
    expect(ur).toBeChecked();
    await user.click(screen.getByTestId('policy-save-level'));
    await waitFor(() => {
      const put = fetchCalls.find((call) => call.path === `/api/settings/profiles/${MAIN.id}/policy` && call.method === 'PUT');
      expect(put).toBeDefined();
      expect(put!.body).toEqual({ expectedVersion: 7, policy: { maxContentLevel: 0, allowUnrated: true } });
    });
  });

  it('脏草稿切换成员需确认:取消则留在原成员且不发新策略请求', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    await user.click(within(group).getByTestId('policy-level-12')); // 制造脏草稿
    const before = policyRequests.filter((id) => id === KID.id).length;

    await user.click(within(bar).getByRole('button', { name: '小孩' }));
    // 未保存确认弹层出现(布局级 Provider 提供)
    const dialog = await screen.findByRole('alertdialog', { name: '未保存的编辑' });
    await user.click(within(dialog).getByRole('button', { name: '继续编辑' }));
    // 取消:仍编辑原成员,不请求新成员策略
    expect(within(bar).getByRole('button', { name: '主档案' })).toHaveAttribute('aria-pressed', 'true');
    expect(policyRequests.filter((id) => id === KID.id).length).toBe(before);
    // 草稿保留:12 仍选中
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
  });

  it('确认放弃切换成员:新成员以硬请求起始,不显示上一成员策略值', async () => {
    const user = userEvent.setup();
    // 主档案等级 0,儿童档案等级 15:切换后必须先出现儿童值
    policies.set(KID.id, { ...policyOf(KID.id), maxContentLevel: 15 });
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    expect(within(group).getByTestId('policy-level-0')).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(bar).getByRole('button', { name: '小孩' }));
    await waitFor(() => expect(policyRequests).toContain(KID.id));
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: '最高内容等级' })).getByTestId('policy-level-15'),
      ).toHaveAttribute('aria-pressed', 'true'),
    );
    expect(policyRequests.filter((id) => id === KID.id)).toHaveLength(1);
  });

  it('频道白名单卡:逐条显示名称与移除;空名单儿童提示;目录选择器搜索/确认去重', async () => {
    const user = userEvent.setup();
    policies.set(MAIN.id, { ...policyOf(MAIN.id), allowedChannelIds: ['ch-cctv1'] });
    renderPage();
    const list = await screen.findByTestId('policy-channel-list');
    await waitFor(() => expect(list).toHaveTextContent('CCTV-1 综合'));
    expect(list).toHaveTextContent('ch-cctv1');

    // 添加频道:目录选择器(搜索 + 多选 + 确认)
    await user.click(screen.getByTestId('policy-add-channel'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    await user.type(within(modal).getByTestId('catalog-picker-search'), 'CCTV');
    await user.click(within(modal).getByTestId('catalog-picker-query'));
    await waitFor(() => expect(within(modal).getByTestId('catalog-picker-item-ch-cctv6')).toBeVisible());
    await user.click(within(modal).getByTestId('catalog-picker-item-ch-cctv6'));
    await user.click(within(modal).getByTestId('catalog-picker-confirm'));

    // 草稿合并:既有 + 新增,去重且保持顺序
    await waitFor(() => expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-6 电影'));
    expect(screen.getByTestId('policy-channel-list').querySelectorAll('li')).toHaveLength(2);

    // 保存名单:整体替换携带两条 ID
    await user.click(screen.getByTestId('policy-save-lists'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy/lists` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(put!.body).toMatchObject({ allowedChannelIds: ['ch-cctv1', 'ch-cctv6'] });
    });
  });

  it('频道白名单为空:儿童档案显示「无法观看任何频道」,成人档案不受限制', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByTestId('policy-channel-empty')).toHaveTextContent('成人档案不受频道名单限制');
    const bar = await screen.findByTestId('profile-avatar-bar');
    await user.click(within(bar).getByRole('button', { name: '小孩' }));
    await waitFor(() =>
      expect(screen.getByTestId('policy-channel-empty')).toHaveTextContent('该成员当前无法观看任何频道'),
    );
  });

  it('未解析的旧 ID 保留为可移除行(是否移除由用户决定)', async () => {
    policies.set(MAIN.id, { ...policyOf(MAIN.id), allowedChannelIds: ['legacy-missing-id'] });
    renderPage();
    const list = await screen.findByTestId('policy-channel-list');
    await waitFor(() => expect(list).toHaveTextContent('未解析的频道'));
    expect(list).toHaveTextContent('legacy-missing-id');
    expect(screen.getByTestId('policy-remove-channel-legacy-missing-id')).toBeVisible();
  });

  it('键盘链路:搜索 Enter 查询 → 候选项 Enter 选中 → 确认添加(与 e2e 键盘路径一致)', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');
    await user.click(screen.getByTestId('policy-add-channel'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    const search = within(modal).getByTestId('catalog-picker-search');
    search.focus();
    await user.keyboard('CCTV-6');
    await user.keyboard('{Enter}');
    const option = await within(modal).findByTestId('catalog-picker-item-ch-cctv6');
    option.focus();
    await user.keyboard('{Enter}');
    const confirm = within(modal).getByTestId('catalog-picker-confirm');
    await waitFor(() => expect(confirm).toBeEnabled());
    confirm.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-6 电影'));
  });

  it('两个保存动作互不清除对方的未保存草稿:保存名单保留等级草稿,保存等级保留名单草稿', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');
    const group = await screen.findByRole('group', { name: '最高内容等级' });

    // 同时制造两份草稿:等级 12 + 移除/新增频道(这里用 UR 开关代表等级侧)
    await user.click(within(group).getByTestId('policy-level-12'));
    await user.click(screen.getByLabelText('允许未评级内容(UR)'));
    await user.click(screen.getByTestId('policy-add-channel'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    await waitFor(() => expect(within(modal).getByTestId('catalog-picker-item-ch-cctv1')).toBeVisible());
    await user.click(within(modal).getByTestId('catalog-picker-item-ch-cctv1'));
    await user.click(within(modal).getByTestId('catalog-picker-confirm'));
    await waitFor(() => expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-1 综合'));

    // 只保存名单:等级与 UR 草稿保持
    await user.click(screen.getByTestId('policy-save-lists'));
    await waitFor(() =>
      expect(
        fetchCalls.some(
          (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy/lists` && call.method === 'PUT',
        ),
      ).toBe(true),
    );
    expect(within(screen.getByRole('group', { name: '最高内容等级' })).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('允许未评级内容(UR)')).toBeChecked();
    // 名单草稿已随成功保存清除 → 服务端现值回填(list 仍只有新增项,但不再是 overrides 驱动)
    expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-1 综合');

    // 再只保存等级:名单部分不变,等级草稿收敛
    await user.click(screen.getByTestId('policy-save-level'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      // 名单保存成功后版本 +1(mock 返回 version 8),等级保存携带最新服务端版本
      expect(put!.body).toEqual({ expectedVersion: 8, policy: { maxContentLevel: 12, allowUnrated: true } });
    });
  });

  it('保存请求在途:冻结等级/UR/名单与档案切换,延迟响应成功后不吞后续编辑', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    const bar = screen.getByTestId('profile-avatar-bar');

    // 先制造等级草稿,再让 PUT 挂起
    await user.click(within(group).getByTestId('policy-level-12'));
    const release = holdPolicyPuts();
    await user.click(screen.getByTestId('policy-save-level'));

    // 在途:等级方卡 / UR / 名单增删 / 头像栏全部冻结
    await waitFor(() => expect(within(group).getByTestId('policy-level-12')).toBeDisabled());
    expect(within(group).getByTestId('policy-level-0')).toBeDisabled();
    expect(screen.getByLabelText('允许未评级内容(UR)')).toBeDisabled();
    expect(screen.getByTestId('policy-add-channel')).toBeDisabled();
    expect(within(bar).getByRole('button', { name: '小孩' })).toBeDisabled();

    // 强点冻结控件:不产生任何新草稿值
    await user.click(within(group).getByTestId('policy-level-0'));
    await user.click(screen.getByLabelText('允许未评级内容(UR)'));
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('允许未评级内容(UR)')).not.toBeChecked();

    release();
    await waitFor(() => expect(within(group).getByTestId('policy-level-12')).toBeEnabled());
    // 成功后覆盖层按提交快照清除,以服务端真值回填:期间没有编辑被吞
    expect(within(group).getByTestId('policy-level-12')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('允许未评级内容(UR)')).not.toBeChecked();
    expect(within(bar).getByRole('button', { name: '小孩' })).toBeEnabled();
  });

  it('保存请求在途:延迟响应成功后不吞掉另一份仍未保存的草稿', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');
    const group = await screen.findByRole('group', { name: '最高内容等级' });
    await screen.findByTestId('policy-channel-empty');

    // 名单侧草稿(添加频道)+ 等级侧草稿
    await user.click(screen.getByTestId('policy-add-channel'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    await waitFor(() => expect(within(modal).getByTestId('catalog-picker-item-ch-cctv1')).toBeVisible());
    await user.click(within(modal).getByTestId('catalog-picker-item-ch-cctv1'));
    await user.click(within(modal).getByTestId('catalog-picker-confirm'));
    await waitFor(() => expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-1 综合'));
    await user.click(within(group).getByTestId('policy-level-15'));

    const release = holdPolicyPuts();
    await user.click(screen.getByTestId('policy-save-level'));
    await waitFor(() => expect(within(group).getByTestId('policy-level-15')).toBeDisabled());
    // 在途期间名单增删同样冻结(移除按钮不可用,选择器不再打开)
    expect(screen.getByTestId('policy-add-channel')).toBeDisabled();
    expect(screen.getByTestId('policy-remove-channel-ch-cctv1')).toBeDisabled();
    release();

    // 等级保存成功只清等级草稿:名单草稿仍在(频道仍在列表,控件恢复可用)
    await waitFor(() => expect(within(group).getByTestId('policy-level-15')).toBeEnabled());
    expect(within(group).getByTestId('policy-level-15')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('policy-channel-list')).toHaveTextContent('CCTV-1 综合');
  });

  it('VOD_ENABLED 关闭:隐藏海报分组与允许/禁止编辑器,保存名单仍原样回传既有名单', async () => {
    policies.set(MAIN.id, {
      ...policyOf(MAIN.id),
      allowedMediaIds: ['series-1', 'legacy-vod'],
      blockedMediaIds: ['movie-1'],
    });
    renderPage();
    await screen.findByTestId('policy-editor');
    // 关闭态:无海报分组 / 禁止名单编辑器
    expect(screen.queryByTestId('policy-media-group-series')).toBeNull();
    expect(screen.queryByTestId('policy-media-group-movie')).toBeNull();
    expect(screen.queryByTestId('policy-add-blocked')).toBeNull();
    expect(screen.queryByTestId('policy-add-series')).toBeNull();

    // 保存名单不丢数据:原样回传服务端现值
    const user = userEvent.setup();
    await user.click(screen.getByTestId('policy-save-lists'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy/lists` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(put!.body).toMatchObject({
        allowedMediaIds: ['series-1', 'legacy-vod'],
        blockedMediaIds: ['movie-1'],
        allowedChannelIds: [],
      });
    });
  });
});