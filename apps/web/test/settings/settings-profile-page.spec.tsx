import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as actionCoordinatorModule from '../../src/app/action-coordinator';
import type { AccountSession, ProfileSummary } from '../../src/app/session-types';
import * as sessionModule from '../../src/app/session-provider';
import {
  SettingsProfilePage,
  isValidPolicy,
  resolveContentRatingLabel,
  type ContentRatingState,
} from '../../src/features/settings/settings-profile-page';
import type { PolicyDto } from '../../src/features/settings/shared/settings-api';
import { queryClient } from '../../src/shared/query/client';

interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

interface FetchStubConfig {
  policy?: Partial<PolicyDto> | 'error' | (() => Promise<Response>);
  pinPatchResponse?: { status: number; body: unknown };
}

let fetchCalls: FetchCall[] = [];
let fetchConfig: FetchStubConfig = {};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function installFetchRouter(config: FetchStubConfig = {}): void {
  fetchCalls = [];
  fetchConfig = config;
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

      if (path.startsWith('/api/settings/profiles/') && path.endsWith('/policy') && method === 'GET') {
        if (typeof fetchConfig.policy === 'function') {
          return fetchConfig.policy();
        }
        if (fetchConfig.policy === 'error') {
          return jsonResponse(
            { type: 'about:blank', title: 'Forbidden', status: 403, code: 'FORBIDDEN', detail: '无权访问策略' },
            403,
          );
        }
        const profileId = path.split('/')[4] ?? 'profile-main';
        return jsonResponse({
          profileId,
          maxContentLevel: 18,
          allowUnrated: true,
          allowedMediaIds: [],
          blockedMediaIds: [],
          allowedChannelIds: [],
          version: 1,
          updatedAt: '2026-01-01T00:00:00Z',
          ...fetchConfig.policy,
        });
      }

      if (path.startsWith('/api/settings/profiles/') && !path.endsWith('/policy') && method === 'PATCH') {
        if (fetchConfig.pinPatchResponse !== undefined) {
          return jsonResponse(fetchConfig.pinPatchResponse.body, fetchConfig.pinPatchResponse.status);
        }
        const payload = body as { expectedVersion: number };
        return jsonResponse({
          id: path.split('/')[4] ?? 'profile-main',
          name: '爸爸',
          avatar: null,
          type: 'adult',
          isDefault: true,
          isMain: true,
          pinProtected: true,
          status: 'active',
          createdAt: '2026-01-01T00:00:00Z',
          version: payload.expectedVersion + 1,
        });
      }

      return jsonResponse({});
    }),
  );
}

function makeProfile(overrides: Partial<ProfileSummary> = {}): ProfileSummary {
  return {
    id: 'profile-main',
    name: '爸爸',
    avatar: null,
    type: 'adult',
    isDefault: true,
    isMain: true,
    pinProtected: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    version: 4,
    ...overrides,
  };
}

function mockSession(profile: ProfileSummary | null, username = 'owner_admin') {
  const refresh = vi.fn().mockResolvedValue(undefined);
  const session: AccountSession = {
    sessionId: 'session-profile-page',
    account: { id: 'acc-1', username, role: 'owner' },
    activeProfile: profile,
    expiresAt: '2026-12-31T23:59:59Z',
    householdId: 'house-1',
    bootstrapRequired: false,
    profileContextVersion: 1,
  };
  vi.spyOn(sessionModule, 'useOptionalSession').mockReturnValue({
    status: 'authenticated',
    session,
    needsReselection: false,
    personalCacheKey: profile !== null ? `house-1:${profile.id}:1` : null,
    refresh,
    applySession: vi.fn(),
    logout: vi.fn(),
  });
  return { refresh };
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings/profile']}>
        <SettingsProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderStatefulPage(
  initialProfile: ProfileSummary | null,
  options?: {
    username?: string;
    clearProfileOnRefresh?: boolean;
    onRefresh?: () => Promise<void>;
  },
) {
  let currentProfile = initialProfile;
  let setProfileState: ((next: ProfileSummary | null) => void) | null = null;
  const startProfileSelection = vi.fn();

  vi.spyOn(actionCoordinatorModule, 'useOptionalAuthAction').mockReturnValue({
    isOpen: false,
    step: 'idle',
    startLogin: vi.fn(),
    startProfileSelection,
    startSettings: vi.fn(),
    cancel: vi.fn(),
  });

  const refresh = vi.fn(async () => {
    if (options?.onRefresh !== undefined) {
      return options.onRefresh();
    }
    if (options?.clearProfileOnRefresh) {
      currentProfile = null;
      setProfileState?.(null);
    }
  });

  vi.spyOn(sessionModule, 'useOptionalSession').mockImplementation(() => ({
    status: 'authenticated',
    session: {
      sessionId: 'session-profile-page',
      account: { id: 'acc-1', username: options?.username ?? 'owner_admin', role: 'owner' },
      activeProfile: currentProfile,
      expiresAt: '2026-12-31T23:59:59Z',
      householdId: 'house-1',
      bootstrapRequired: false,
      profileContextVersion: 1,
    },
    needsReselection: currentProfile === null,
    personalCacheKey: currentProfile !== null ? `house-1:${currentProfile.id}:1` : null,
    refresh,
    applySession: vi.fn(),
    logout: vi.fn(),
  }));

  function Harness() {
    const [profile, setProfile] = useState<ProfileSummary | null>(initialProfile);
    setProfileState = setProfile;
    currentProfile = profile;
    return <SettingsProfilePage />;
  }

  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings/profile']}>
        <Harness />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return {
    ...view,
    refresh,
    startProfileSelection,
    setProfile: (next: ProfileSummary | null) => {
      currentProfile = next;
      act(() => {
        setProfileState?.(next);
      });
    },
  };
}

describe('我的档案页（/settings/profile）', () => {
  beforeEach(() => {
    queryClient.clear();
    installFetchRouter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('主管理员渲染页头、居中名片 Hero 与四行信息：策略加载中显示「加载中…」，完成后显示「无限制」', async () => {
    const deferred: { resolve?: (response: Response) => void } = {};
    installFetchRouter({
      policy: () =>
        new Promise<Response>((resolve) => {
          deferred.resolve = resolve;
        }),
    });
    mockSession(makeProfile({ isMain: true, pinProtected: true, name: '爸爸' }), 'owner_admin');
    renderPage();

    expect(screen.getByTestId('settings-profile-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '我的档案' })).toBeInTheDocument();

    const hero = screen.getByTestId('profile-hero');
    expect(within(hero).getByRole('heading', { level: 2, name: '爸爸' })).toBeInTheDocument();
    expect(within(hero).getByTestId('profile-role-badge')).toHaveTextContent('家庭主管理员');
    expect(within(hero).getByTestId('profile-avatar-edit-trigger')).toHaveAttribute('aria-label', '修改头像');

    expect(within(screen.getByTestId('profile-info-name')).getByText('身份名')).toBeInTheDocument();
    expect(within(screen.getByTestId('profile-info-name')).getByText('爸爸')).toBeInTheDocument();

    expect(within(screen.getByTestId('profile-info-username')).getByText('用户名')).toBeInTheDocument();
    expect(within(screen.getByTestId('profile-info-username')).getByText('owner_admin')).toBeInTheDocument();

    expect(within(screen.getByTestId('profile-info-pin')).getByText('PIN')).toBeInTheDocument();
    expect(screen.getByTestId('profile-pin-status')).toHaveTextContent('开启');
    expect(screen.getByTestId('profile-pin-edit-trigger')).toHaveTextContent('修改');

    expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('加载中…');
    expect(screen.getByTestId('profile-content-rating')).not.toHaveTextContent('无限制');

    await waitFor(() => {
      expect(fetchCalls.some((call) => call.path === '/api/settings/profiles/profile-main/policy')).toBe(true);
    });

    deferred.resolve?.(
      jsonResponse({
        profileId: 'profile-main',
        maxContentLevel: 18,
        allowUnrated: true,
        allowedMediaIds: [],
        blockedMediaIds: [],
        allowedChannelIds: [],
        version: 1,
        updatedAt: '2026-01-01T00:00:00Z',
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('无限制');
    });
    expect(screen.queryByTestId('profile-non-main-note')).toBeNull();
  });

  it('主管理员策略受限时正确展示内容分级文案，策略请求失败时显示「读取失败」而非「无限制」', async () => {
    installFetchRouter({ policy: { maxContentLevel: 12, allowUnrated: false } });
    mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    const { unmount } = renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('最高 12+（不含未分级）');
    });
    unmount();

    queryClient.clear();
    installFetchRouter({ policy: { maxContentLevel: 12, allowUnrated: true } });
    mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    const second = renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('最高 12+');
    });
    second.unmount();

    queryClient.clear();
    installFetchRouter({ policy: 'error' });
    mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('读取失败');
    });
    expect(screen.getByTestId('profile-content-rating')).not.toHaveTextContent('无限制');
  });

  it('策略接口返回 null、越界/非整数或非法 allowUnrated 时显示「读取失败」且不崩溃，边界值 0 与 18 正确渲染', async () => {
    const invalidPayloads: unknown[] = [
      null,
      { profileId: 'profile-main', maxContentLevel: 19, allowUnrated: true },
      { profileId: 'profile-main', maxContentLevel: -1, allowUnrated: true },
      { profileId: 'profile-main', maxContentLevel: 12.5, allowUnrated: true },
      { profileId: 'profile-main', maxContentLevel: 12, allowUnrated: 'true' },
    ];

    for (const payload of invalidPayloads) {
      queryClient.clear();
      installFetchRouter({ policy: () => Promise.resolve(jsonResponse(payload, 200)) });
      mockSession(makeProfile({ id: 'profile-main', isMain: true }));
      const view = renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('读取失败');
      });
      expect(screen.getByTestId('profile-content-rating')).not.toHaveTextContent('无限制');
      view.unmount();
    }

    const boundaryCases: Array<{ maxContentLevel: number; allowUnrated: boolean; expected: string }> = [
      { maxContentLevel: 0, allowUnrated: false, expected: '最高 0+（不含未分级）' },
      { maxContentLevel: 18, allowUnrated: false, expected: '最高 18+（不含未分级）' },
    ];

    for (const { maxContentLevel, allowUnrated, expected } of boundaryCases) {
      queryClient.clear();
      installFetchRouter({ policy: { maxContentLevel, allowUnrated } });
      mockSession(makeProfile({ id: 'profile-main', isMain: true }));
      const view = renderPage();

      await waitFor(() => {
        expect(screen.getByTestId('profile-content-rating')).toHaveTextContent(expected);
      });
      view.unmount();
    }
  });

  it('标准非主成员展示「未开启」且无 PIN 修改按钮，不请求管理策略并展示真实角色分级说明', () => {
    mockSession(
      makeProfile({
        id: 'profile-member',
        name: '妈妈',
        type: 'adult',
        isMain: false,
        pinProtected: false,
      }),
      'family_account',
    );
    renderPage();

    expect(screen.getByTestId('profile-role-badge')).toHaveTextContent('标准家庭成员');
    expect(within(screen.getByTestId('profile-info-name')).getByText('妈妈')).toBeInTheDocument();
    expect(within(screen.getByTestId('profile-info-username')).getByText('family_account')).toBeInTheDocument();
    expect(screen.getByTestId('profile-pin-status')).toHaveTextContent('未开启');
    expect(screen.queryByTestId('profile-pin-edit-trigger')).toBeNull();
    expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('成人档案（由主管理员配置）');
    expect(screen.getByTestId('profile-non-main-note')).toHaveTextContent(
      'PIN 与内容分级由主管理员在「家庭成员」中维护。',
    );
    expect(fetchCalls.some((call) => call.path.endsWith('/policy'))).toBe(false);
  });

  it('儿童档案展示儿童徽章、真实儿童分级说明且不请求管理策略', () => {
    mockSession(
      makeProfile({
        id: 'profile-child',
        name: '豆豆',
        type: 'child',
        isMain: false,
        pinProtected: true,
      }),
      'family_account',
    );
    renderPage();

    expect(screen.getByTestId('profile-role-badge')).toHaveTextContent('儿童档案');
    expect(screen.getByTestId('profile-pin-status')).toHaveTextContent('开启');
    expect(screen.queryByTestId('profile-pin-edit-trigger')).toBeNull();
    expect(screen.getByTestId('profile-content-rating')).toHaveTextContent('儿童分级限制（由主管理员配置）');
    expect(screen.getByTestId('profile-non-main-note')).toBeInTheDocument();
    expect(fetchCalls.some((call) => call.path.endsWith('/policy'))).toBe(false);
  });

  it('主管理员修改 PIN 弹层：提交后不写入 MutationCache，会话清空后呈现「PIN 已更新」确认卡与重选入口', async () => {
    const user = userEvent.setup();
    const { refresh, startProfileSelection, setProfile } = renderStatefulPage(
      makeProfile({ id: 'profile-main', isMain: true, version: 4 }),
      { clearProfileOnRefresh: true },
    );

    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const modal = screen.getByTestId('profile-pin-modal');
    expect(modal).toBeInTheDocument();

    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '654321');
    await user.type(within(modal).getByLabelText('当前账号密码'), 'OwnerPass#2026');
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-pin-modal')).toBeNull();
      expect(screen.getByTestId('profile-pin-updated-notice')).toBeInTheDocument();
    });

    const patch = fetchCalls.find(
      (call) => call.method === 'PATCH' && call.path === '/api/settings/profiles/profile-main',
    );
    expect(patch?.body).toEqual({
      expectedVersion: 4,
      pin: '654321',
      clearPin: false,
      ownerPassword: 'OwnerPass#2026',
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);

    const notice = screen.getByTestId('profile-pin-updated-notice');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent('PIN 已更新');
    expect(notice).toHaveTextContent('为保障安全，当前档案已退出锁定，请使用新 PIN 重新进入档案。');
    expect(screen.queryByText('尚未选择档案。')).toBeNull();

    await user.click(within(notice).getByTestId('profile-reselect-action'));
    expect(startProfileSelection).toHaveBeenCalledWith('/settings/profile');

    setProfile(makeProfile({ id: 'profile-main', isMain: true, version: 5 }));
    expect(screen.queryByTestId('profile-pin-updated-notice')).toBeNull();
    expect(screen.queryByTestId('profile-pin-updated-banner')).toBeNull();
    expect(screen.getByTestId('profile-hero')).toBeInTheDocument();
  });

  it('修改 PIN 成功后若 session 刷新挂起：立即隐藏旧名片与修改按钮并展示「PIN 已更新」确认卡，清空后重选恢复名片', async () => {
    const user = userEvent.setup();
    let resolveRefresh!: () => void;
    const refreshPromise = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });

    const { refresh, startProfileSelection, setProfile } = renderStatefulPage(
      makeProfile({ id: 'profile-main', isMain: true, version: 4 }),
      { onRefresh: () => refreshPromise },
    );

    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const modal = screen.getByTestId('profile-pin-modal');
    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '654321');
    await user.type(within(modal).getByLabelText('当前账号密码'), 'OwnerPass#2026');
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-pin-modal')).toBeNull();
      expect(screen.getByTestId('profile-pin-updated-notice')).toBeInTheDocument();
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('profile-hero')).toBeNull();
    expect(screen.queryByTestId('profile-pin-edit-trigger')).toBeNull();
    expect(screen.getByTestId('profile-pin-updated-notice')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('profile-reselect-action')).toBeInTheDocument();

    await user.click(screen.getByTestId('profile-reselect-action'));
    expect(startProfileSelection).toHaveBeenCalledWith('/settings/profile');

    setProfile(null);
    await act(async () => {
      resolveRefresh();
      await refreshPromise;
    });
    expect(screen.getByTestId('profile-pin-updated-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-hero')).toBeNull();

    setProfile(makeProfile({ id: 'profile-main', isMain: true, version: 5 }));
    expect(screen.queryByTestId('profile-pin-updated-notice')).toBeNull();
    expect(screen.getByTestId('profile-hero')).toBeInTheDocument();
    expect(screen.getByTestId('profile-pin-edit-trigger')).toBeInTheDocument();
  });

  it('修改 PIN 成功后若 session 刷新拒绝：无未处理异常，保持在「PIN 已更新」确认卡且重选按钮可用', async () => {
    const user = userEvent.setup();
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown): void => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);

    try {
      const { refresh, startProfileSelection } = renderStatefulPage(
        makeProfile({ id: 'profile-main', isMain: true, version: 4 }),
        { onRefresh: () => Promise.reject(new Error('network')) },
      );

      await user.click(screen.getByTestId('profile-pin-edit-trigger'));
      const modal = screen.getByTestId('profile-pin-modal');
      await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '654321');
      await user.type(within(modal).getByLabelText('当前账号密码'), 'OwnerPass#2026');
      await user.click(within(modal).getByTestId('profile-pin-submit'));

      await waitFor(() => {
        expect(screen.queryByTestId('profile-pin-modal')).toBeNull();
        expect(screen.getByTestId('profile-pin-updated-notice')).toBeInTheDocument();
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(refresh).toHaveBeenCalledTimes(1);
      expect(unhandledRejections).toHaveLength(0);
      expect(screen.queryByTestId('profile-hero')).toBeNull();
      expect(screen.queryByTestId('profile-pin-edit-trigger')).toBeNull();

      await user.click(screen.getByTestId('profile-reselect-action'));
      expect(startProfileSelection).toHaveBeenCalledWith('/settings/profile');
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  it('修改 PIN 弹层：客户端校验拦截非法 PIN 与空密码，就地呈现 role=alert 且不发起 PATCH', async () => {
    const user = userEvent.setup();
    mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    renderPage();

    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const modal = screen.getByTestId('profile-pin-modal');

    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '123');
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    expect(within(modal).getByRole('alert')).toHaveTextContent('PIN 必须为 6 位数字');
    expect(fetchCalls.filter((call) => call.method === 'PATCH')).toHaveLength(0);

    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '456');
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    expect(within(modal).getByRole('alert')).toHaveTextContent('请输入当前账号密码');
    expect(fetchCalls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
    expect(screen.getByTestId('profile-pin-modal')).toBeInTheDocument();
  });

  it('修改 PIN 弹层：密码错误（403）或版本冲突（409）就地 role=alert，弹层保持且不刷新会话', async () => {
    const user = userEvent.setup();
    installFetchRouter({
      pinPatchResponse: {
        status: 403,
        body: {
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          code: 'PARENT_VERIFICATION_FAILED',
          detail: '主账号密码不正确，请重试',
        },
      },
    });
    const { refresh } = mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    renderPage();

    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const modal = screen.getByTestId('profile-pin-modal');

    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '112233');
    await user.type(within(modal).getByLabelText('当前账号密码'), 'WrongPass');
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    expect(await within(modal).findByRole('alert')).toHaveTextContent('主账号密码不正确，请重试');
    expect(screen.getByTestId('profile-pin-modal')).toBeInTheDocument();
    expect(within(modal).getByLabelText('当前账号密码')).toHaveValue('WrongPass');
    expect(refresh).not.toHaveBeenCalled();

    // 切换为 409 版本冲突再次提交
    fetchConfig.pinPatchResponse = {
      status: 409,
      body: {
        type: 'about:blank',
        title: 'Version Conflict',
        status: 409,
        code: 'VERSION_CONFLICT',
        detail: '目标数据已被其他操作修改，请刷新后重试',
      },
    };
    await user.click(within(modal).getByTestId('profile-pin-submit'));

    expect(await within(modal).findByRole('alert')).toHaveTextContent('目标数据已被其他操作修改');
    expect(screen.getByTestId('profile-pin-modal')).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it('修改 PIN 弹层：取消与 Escape 关闭弹层不发起 PATCH，重开后输入态重置', async () => {
    const user = userEvent.setup();
    mockSession(makeProfile({ id: 'profile-main', isMain: true }));
    renderPage();

    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const modal = screen.getByTestId('profile-pin-modal');
    await user.type(within(modal).getByLabelText('新 PIN（6 位数字）'), '999888');
    await user.type(within(modal).getByLabelText('当前账号密码'), 'temp-pass');
    await user.click(within(modal).getByTestId('profile-pin-cancel'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-pin-modal')).toBeNull();
    });
    expect(fetchCalls.filter((call) => call.method === 'PATCH')).toHaveLength(0);

    // 重开后卸载清空，再用 Escape 关闭
    await user.click(screen.getByTestId('profile-pin-edit-trigger'));
    const reopened = screen.getByTestId('profile-pin-modal');
    expect(within(reopened).getByLabelText('新 PIN（6 位数字）')).toHaveValue('');
    expect(within(reopened).getByLabelText('当前账号密码')).toHaveValue('');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('profile-pin-modal')).toBeNull();
    });
    expect(fetchCalls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('无激活档案时展示「尚未选择档案。」且不渲染名片、信息列表或 PIN 更新提示', () => {
    mockSession(null);
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: '我的档案' })).toBeInTheDocument();
    expect(screen.getByText('尚未选择档案。')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-pin-updated-notice')).toBeNull();
    expect(screen.queryByTestId('profile-hero')).toBeNull();
    expect(screen.queryByTestId('profile-info-list')).toBeNull();
    expect(fetchCalls).toHaveLength(0);
  });

  it('isValidPolicy 与 resolveContentRatingLabel 严格校验 0..18 整数与布尔契约', () => {
    expect(isValidPolicy(null)).toBe(false);
    expect(isValidPolicy(undefined)).toBe(false);
    expect(isValidPolicy({ maxContentLevel: 19, allowUnrated: true })).toBe(false);
    expect(isValidPolicy({ maxContentLevel: -1, allowUnrated: true })).toBe(false);
    expect(isValidPolicy({ maxContentLevel: 12.5, allowUnrated: false })).toBe(false);
    expect(isValidPolicy({ maxContentLevel: 12, allowUnrated: 'true' })).toBe(false);
    expect(isValidPolicy({ maxContentLevel: 0, allowUnrated: false })).toBe(true);
    expect(isValidPolicy({ maxContentLevel: 18, allowUnrated: true })).toBe(true);

    const cases: Array<[ContentRatingState, string]> = [
      [{ kind: 'loading' }, '加载中…'],
      [{ kind: 'error' }, '读取失败'],
      [{ kind: 'ready', policy: { maxContentLevel: 18, allowUnrated: true } }, '无限制'],
      [{ kind: 'ready', policy: { maxContentLevel: 18, allowUnrated: false } }, '最高 18+（不含未分级）'],
      [{ kind: 'ready', policy: { maxContentLevel: 0, allowUnrated: false } }, '最高 0+（不含未分级）'],
      [{ kind: 'ready', policy: { maxContentLevel: 12, allowUnrated: true } }, '最高 12+'],
      [{ kind: 'ready', policy: { maxContentLevel: 12, allowUnrated: false } }, '最高 12+（不含未分级）'],
      [{ kind: 'ready', policy: { maxContentLevel: 19, allowUnrated: true } }, '读取失败'],
      [{ kind: 'ready', policy: { maxContentLevel: -1, allowUnrated: true } }, '读取失败'],
      [{ kind: 'ready', policy: { maxContentLevel: 12.5, allowUnrated: true } }, '读取失败'],
      [{ kind: 'ready', policy: { maxContentLevel: Number.NaN, allowUnrated: true } }, '读取失败'],
      [{ kind: 'managed', profileType: 'adult' }, '成人档案（由主管理员配置）'],
      [{ kind: 'managed', profileType: 'child' }, '儿童分级限制（由主管理员配置）'],
    ];
    for (const [state, expected] of cases) {
      expect(resolveContentRatingLabel(state)).toBe(expected);
    }
  });
});
