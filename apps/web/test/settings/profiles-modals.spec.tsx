import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { SettingsProfilesPage } from '../../src/features/settings/settings-profiles-page';
import { useAppToast } from '../../src/shared/ui';
import { queryClient as appQueryClient } from '../../src/shared/query/client';

/**
 * 成员管理全部操作弹层化(统一 Modal 承载):
 * - 新增成员/编辑与 PIN/主档案转移均为 shadcn Dialog(组件挂载即开弹层);
 * - 取消(按钮或 Escape)关闭弹层且不发起任何写请求;
 * - 停用/清 PIN 与单次密码确认本就是 Modal(T024 已覆盖,不在此重复)。
 */

// 间谍 useAppToast:变更反馈经共享 ui 出口取用轻反馈;这里替换为可断言的 spy
import type * as SharedUiModule from '../../src/shared/ui';

vi.mock('../../src/shared/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUiModule>();
  return {
    ...actual,
    useAppToast: vi.fn(),
  };
});

vi.mocked(useAppToast).mockReturnValue({
  success: vi.fn(() => 'toast-id'),
  error: vi.fn(() => 'toast-id'),
  warning: vi.fn(() => 'toast-id'),
  info: vi.fn(() => 'toast-id'),
});

interface FetchCall {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

let fetchCalls: FetchCall[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const MAIN = {
  id: 'p-main',
  name: '现任主',
  avatar: null,
  type: 'adult',
  isDefault: true,
  isMain: true,
  pinProtected: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 3,
};
const KID = {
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
const ADULT = {
  id: 'p-adult',
  name: '成年家人',
  avatar: null,
  type: 'adult',
  isDefault: false,
  isMain: false,
  pinProtected: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 2,
};
const HOUSEHOLD = { name: '家', language: 'zh', timezone: 'Asia/Shanghai', version: 1, mainProfileVersion: 3 };

function renderPage(): void {
  // T025:档案页迁移 useAppQuery/useAppMutation 后需 QueryClientProvider;
  // 变更失效固定经应用单例(hooks.ts),观察端必须挂同一实例
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/profiles']}>
      <QueryClientProvider client={appQueryClient}>
        <SettingsAccessProvider>
          <Routes>
            <Route path="/settings/profiles" element={<SettingsProfilesPage />} />
          </Routes>
        </SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function writeCalls(): FetchCall[] {
  return fetchCalls.filter((call) => call.method !== 'GET');
}

beforeEach(() => {
  fetchCalls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), 'http://localhost:3000');
      const call: FetchCall = {
        method: (init?.method ?? 'GET').toUpperCase(),
        path: url.pathname,
        body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      };
      fetchCalls.push(call);
      if (call.path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (call.path === '/api/settings/profiles' && call.method === 'GET') {
        return jsonResponse([MAIN, KID, ADULT]);
      }
      if (call.path === '/api/settings/profiles' && call.method === 'POST') {
        return jsonResponse({ ...KID, id: 'p-new', name: String((call.body as { name: string }).name), version: 1 });
      }
      if (call.path === '/api/settings/profiles/p-kid' && call.method === 'PATCH') {
        return jsonResponse({ ...KID, version: 2 });
      }
      if (call.path === '/api/settings/household') {
        return jsonResponse(HOUSEHOLD);
      }
      if (call.path === '/api/settings/main-profile' && call.method === 'PUT') {
        return jsonResponse({ mainProfileId: KID.id, mainProfileVersion: 4 });
      }
      return jsonResponse({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  appQueryClient.clear();
});

describe('成员管理 · 全部操作弹层化', () => {
  it('新增成员:弹层呈现「新建档案」;取消关闭且不发起写请求', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('create-profile-open'));
    expect(screen.getByRole('dialog', { name: '新建档案' })).toBeInTheDocument();
    expect(screen.getByTestId('create-profile-modal')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '新建档案' })).not.toBeInTheDocument());
    expect(writeCalls()).toHaveLength(0);
  });

  it('新增成员:弹层内提交创建 POST 且弹层关闭(表单提交语义不变)', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('create-profile-open'));

    await user.type(screen.getByLabelText('档案名称'), '新家人');
    await user.click(screen.getByTestId('create-profile-submit'));

    await waitFor(() => expect(screen.queryByTestId('create-profile-modal')).not.toBeInTheDocument());
    const create = writeCalls().find((call) => call.method === 'POST' && call.path === '/api/settings/profiles');
    expect(create).toBeDefined();
    expect((create?.body as { name: string }).name).toBe('新家人');
  });

  it('新增成员弹层支持 Escape 关闭(取消语义,不发起写请求)', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('create-profile-open'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('create-profile-modal')).not.toBeInTheDocument());
    expect(writeCalls()).toHaveLength(0);
  });

  it('编辑与 PIN:弹层呈现「编辑档案」;取消关闭且不发起 PATCH', async () => {
    const user = userEvent.setup();
    renderPage();
    // 头像栏先选中要管理的成员,详情动作随所选成员变化
    const bar = await screen.findByTestId('profile-avatar-bar');
    await user.click(within(bar).getByRole('button', { name: '小孩' }));
    await user.click(await screen.findByTestId(`profile-edit-${KID.id}`));
    expect(screen.getByRole('dialog', { name: '编辑档案 小孩' })).toBeInTheDocument();
    expect(screen.getByTestId('edit-profile-modal')).toBeInTheDocument();
    expect(screen.getByLabelText('名称')).toHaveValue('小孩');

    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByTestId('edit-profile-modal')).not.toBeInTheDocument());
    expect(writeCalls()).toHaveLength(0);
  });

  it('主档案转移:弹层呈现候选单选;取消关闭且不发起 PUT', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId(`profile-transfer-${MAIN.id}`));
    // 打开转移前显式 refetch 取新(CAS 三版本),候选列表在弹层内呈现
    expect(await screen.findByRole('dialog', { name: '主档案转移(三项版本校验)' })).toBeInTheDocument();
    expect(screen.getByTestId('transfer-main-modal')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /成年家人/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '主档案转移(三项版本校验)' })).not.toBeInTheDocument(),
    );
    expect(writeCalls()).toHaveLength(0);
  });
});
