import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { SettingsProfilesPage } from '../../src/features/settings/settings-profiles-page';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import { AppToastRegion } from '../../src/shared/ui';
import type { ProfileSummary } from '../../src/features/settings/shared/settings-api';

/**
 * 成员管理:头像栏 + 所选成员详情 + 原有动作条件。
 * - 「新增成员」固定在页头,不随选择变化,也不因选择而重复;
 * - 详情动作只针对所选成员:切换后旧成员的动作入口消失;
 * - 动作条件保留:主档案可转移主档案、不可清 PIN;非主档案已设 PIN 可清 PIN;
 *   已停用档案不再呈现「停用成员」;
 * - 头像栏保留姓名、主档案与已停用标记(选择只改管理目标)。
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

const PINNED: ProfileSummary = {
  id: 'p-pinned',
  name: '爸爸',
  avatar: null,
  type: 'adult',
  isDefault: false,
  isMain: false,
  pinProtected: true,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 2,
};

const DISABLED: ProfileSummary = {
  id: 'p-off',
  name: '旧成员',
  avatar: 'preset:cat',
  type: 'child',
  isDefault: false,
  isMain: false,
  pinProtected: false,
  status: 'disabled',
  createdAt: '2026-01-01T00:00:00.000Z',
  version: 1,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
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
        body = JSON.parse(init.body);
      }
      fetchCalls.push({ method, path, body });
      if (path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (path === '/api/settings/profiles' && method === 'GET') {
        return jsonResponse([MAIN, PINNED, DISABLED]);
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('成员管理:头像栏 + 所选成员详情', () => {
  beforeEach(() => {
    installFetchMock();
  });

  it('新增成员固定在页头,进入页面时只有一个入口', async () => {
    renderPage();
    await screen.findByTestId('profile-avatar-bar');
    const createButtons = screen.getAllByTestId('create-profile-open');
    expect(createButtons).toHaveLength(1);
    expect(createButtons[0]!.closest('[data-testid="profile-detail"]')).toBeNull();
  });

  it('详情动作只针对所选成员:切换后旧成员动作入口消失', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    // 默认选中主档案:可转移主档案,不可清 PIN(主档案不可清)
    expect(screen.getByTestId('profile-transfer-p-main')).toBeVisible();
    expect(screen.queryByTestId('profile-clearpin-p-main')).toBeNull();
    expect(screen.queryByTestId('profile-edit-p-pinned')).toBeNull();

    await user.click(within(bar).getByRole('button', { name: '爸爸' }));
    // 切换后:主档案动作消失,新成员动作出现(非主档案已设 PIN → 可清 PIN)
    expect(screen.queryByTestId('profile-transfer-p-main')).toBeNull();
    expect(screen.getByTestId('profile-edit-p-pinned')).toBeVisible();
    expect(screen.getByTestId('profile-clearpin-p-pinned')).toBeVisible();
    expect(screen.getByTestId('profile-disable-p-pinned')).toBeVisible();
  });

  it('已停用成员的详情保留停用标记,但不提供重复停用;头像栏标记不因选择丢失', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    // 停用标记在头像栏可读名中保留
    expect(within(bar).getByRole('button', { name: '旧成员 · 已停用' })).toBeVisible();

    await user.click(within(bar).getByRole('button', { name: '旧成员 · 已停用' }));
    await waitFor(() => expect(screen.getByTestId('profile-detail')).toHaveTextContent('旧成员'));
    expect(screen.getByTestId('profile-detail')).toHaveTextContent('已停用');
    expect(screen.queryByTestId('profile-disable-p-off')).toBeNull();
    // 选择只改管理目标:主档案标记仍在头像栏
    expect(within(bar).getByRole('button', { name: '主档案' })).toBeVisible();
  });

  it('键盘切换成员:Enter 选择后详情跟随', async () => {
    const user = userEvent.setup();
    renderPage();
    const bar = await screen.findByTestId('profile-avatar-bar');
    const pinned = within(bar).getByRole('button', { name: '爸爸' });
    pinned.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByTestId('profile-detail')).toHaveTextContent('爸爸'));
    expect(pinned).toHaveAttribute('aria-pressed', 'true');
  });
});