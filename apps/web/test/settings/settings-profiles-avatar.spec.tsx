import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { SettingsProfilesPage } from '../../src/features/settings/settings-profiles-page';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import { AppToastRegion } from '../../src/shared/ui';
import type { ProfileSummary } from '../../src/features/settings/shared/settings-api';

/**
 * 022 · 成员管理头像（spec US2 / FR-004 / FR-007）：
 * - 列表行渲染当前头像（预置图标 / 首字回退）；
 * - 新建表单：选中预置 → POST /settings/profiles 带 avatar；未选 → 不带 avatar 字段；
 * - 编辑表单：改头像后 dirty 成立，保存 PATCH 带 avatar + expectedVersion；
 * - 编辑表单：清除头像 → PATCH avatar: null；
 * - 头像本身不触发单次密码（013 常规运维口径）。
 */

interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

let fetchCalls: FetchCall[] = [];

const MAIN: ProfileSummary = {
  id: 'p-main',
  name: '主档案',
  avatar: null,
  type: 'adult',
  isDefault: true,
  isMain: true,
  pinProtected: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 3,
};

const KID: ProfileSummary = {
  id: 'p-kid',
  name: '小孩',
  avatar: 'preset:rabbit',
  type: 'child',
  isDefault: false,
  isMain: false,
  pinProtected: false,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 5,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function installFetchMock(): void {
  fetchCalls = [];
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

      if (path === '/api/settings/profiles' && method === 'GET') {
        return jsonResponse([MAIN, KID]);
      }
      if (path === '/api/settings/profiles' && method === 'POST') {
        const input = body as { name: string; type: 'adult' | 'child'; avatar?: string };
        return jsonResponse(
          {
            id: 'p-new',
            name: input.name,
            avatar: input.avatar ?? null,
            type: input.type,
            isDefault: false,
            isMain: false,
            pinProtected: false,
            status: 'active',
            createdAt: '2026-01-01T00:00:00.000Z',
            version: 1,
          },
          201,
        );
      }
      if (path === `/api/settings/profiles/${KID.id}` && method === 'PATCH') {
        return jsonResponse({ ...KID, ...(body as object), version: KID.version + 1 });
      }
      if (path === '/api/settings/household') {
        return jsonResponse({
          id: 'hh-1',
          name: '我的家庭',
          language: 'zh-CN',
          timezone: 'Asia/Shanghai',
          version: 1,
          mainProfileVersion: 3,
        });
      }
      return jsonResponse({});
    }),
  );
}

function renderPage(): void {
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/profiles']}>
      <QueryClientProvider client={appQueryClient}>
        <AppToastRegion />
        <SettingsAccessProvider>
          <Routes>
            <Route path="/settings/profiles" element={<SettingsProfilesPage />} />
          </Routes>
        </SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('022 · 成员管理头像', () => {
  beforeEach(() => {
    installFetchMock();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('头像栏渲染各自头像：预置显示图标，null 显示姓名首字', async () => {
    renderPage();
    const list = await screen.findByTestId('profile-list');

    const kidRow = within(list).getByTestId(`avatar-bar-${KID.id}`).closest('li') as HTMLElement;
    const kidAvatar = kidRow.querySelector('[data-testid="profile-avatar"]');
    expect(kidAvatar).toHaveAttribute('data-avatar-kind', 'preset');
    expect(kidRow.querySelector('svg.lucide-rabbit')).not.toBeNull();

    const mainRow = within(list).getByTestId(`avatar-bar-${MAIN.id}`).closest('li') as HTMLElement;
    expect(mainRow.querySelector('[data-testid="profile-avatar"]')).toHaveAttribute(
      'data-avatar-kind',
      'initial',
    );
    expect(mainRow.querySelector('[data-testid="profile-avatar"]')).toHaveTextContent('主');
  });

  it('头像栏:选中项更大且可切换,详情动作跟随所选成员', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');

    const mainButton = within(bar).getByRole('button', { name: '主档案' });
    const kidButton = within(bar).getByRole('button', { name: '小孩' });
    // 默认选中首项:选中头像 lg(size-20),未选中 md(size-10)
    expect(mainButton).toHaveAttribute('aria-pressed', 'true');
    expect(mainButton.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-20');
    expect(kidButton.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-10');
    // 首项默认选中时左垫片使头像精确居中(容器 padding-inline = calc(50% - 3rem))
    expect(bar.querySelector('[data-testid="profile-list"]')).toHaveClass('px-[calc(50%-3rem)]');
    // 默认详情展示首项
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('主档案');

    await user.click(kidButton);
    expect(kidButton).toHaveAttribute('aria-pressed', 'true');
    expect(mainButton).toHaveAttribute('aria-pressed', 'false');
    // 选中头像变大,原选中项回到小号
    expect(kidButton.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-20');
    expect(mainButton.querySelector('[data-testid="profile-avatar"]')).toHaveClass('size-10');
    // 详情与动作切到所选成员,姓名与停用标记不受影响
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('小孩');
    expect(within(bar).getByRole('button', { name: '主档案' })).toBeVisible();
    expect(screen.getByTestId(`profile-edit-${KID.id}`)).toBeVisible();
  });

  it('新建表单选中预置 → POST 携带 avatar；未选时请求体无 avatar 字段', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('profile-list');

    // 情况一：不选头像 → 请求体不含 avatar
    await user.click(screen.getByTestId('create-profile-open'));
    const firstForm = await screen.findByRole('form', { name: '新建档案' });
    await user.type(within(firstForm).getByLabelText('档案名称'), '新成员A');
    await user.click(within(firstForm).getByTestId('create-profile-submit'));
    await waitFor(() => {
      expect(fetchCalls.filter((call) => call.method === 'POST')).toHaveLength(1);
    });
    const firstCreate = fetchCalls.find((call) => call.method === 'POST');
    expect(firstCreate?.body).toMatchObject({ name: '新成员A', type: 'child' });
    expect(firstCreate?.body).not.toHaveProperty('avatar');

    // 情况二：选预置 → 请求体带 avatar
    await waitFor(() => {
      expect(screen.queryByRole('form', { name: '新建档案' })).toBeNull();
    });
    await user.click(screen.getByTestId('create-profile-open'));
    const secondForm = await screen.findByRole('form', { name: '新建档案' });
    await user.type(within(secondForm).getByLabelText('档案名称'), '新成员B');
    await user.click(within(secondForm).getByRole('radio', { name: '小鸟头像' }));
    await user.click(within(secondForm).getByTestId('create-profile-submit'));
    await waitFor(() => {
      expect(fetchCalls.filter((call) => call.method === 'POST')).toHaveLength(2);
    });
    expect(fetchCalls.filter((call) => call.method === 'POST')[1]?.body).toMatchObject({
      name: '新成员B',
      avatar: 'preset:bird',
    });
  });

  it('编辑表单仅改头像也可保存：PATCH 带 avatar + expectedVersion，且不需要密码', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    // 先在头像栏选中要管理的成员(详情动作只针对所选成员)
    await user.click(within(bar).getByRole('button', { name: '小孩' }));

    await user.click(screen.getByTestId(`profile-edit-${KID.id}`));
    const form = await screen.findByRole('form', { name: `编辑档案 ${KID.name}` });

    // 初始无改动：保存禁用
    const save = within(form).getByRole('button', { name: '保存' });
    expect(save).toBeDisabled();

    await user.click(within(form).getByRole('radio', { name: '火箭头像' }));
    expect(save).toBeEnabled();
    await user.click(save);

    await waitFor(() => {
      const patch = fetchCalls.find((call) => call.method === 'PATCH');
      expect(patch).toBeDefined();
    });
    const patch = fetchCalls.find((call) => call.method === 'PATCH');
    expect(patch?.path).toBe(`/api/settings/profiles/${KID.id}`);
    expect(patch?.body).toEqual({
      expectedVersion: KID.version,
      avatar: 'preset:rocket',
      clearPin: false,
    });
    // 仅改头像不触发单次密码弹窗
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('编辑表单清除头像 → PATCH avatar: null', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    await user.click(within(bar).getByRole('button', { name: '小孩' }));

    await user.click(screen.getByTestId(`profile-edit-${KID.id}`));
    const form = await screen.findByRole('form', { name: `编辑档案 ${KID.name}` });
    await user.click(within(form).getByRole('button', { name: /清除头像/ }));
    await user.click(within(form).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const patch = fetchCalls.find((call) => call.method === 'PATCH');
      expect(patch?.body).toMatchObject({ avatar: null, expectedVersion: KID.version });
    });
  });
});