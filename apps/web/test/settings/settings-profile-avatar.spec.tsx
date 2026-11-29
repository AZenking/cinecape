import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSession } from '../../src/app/session-types';
import * as sessionModule from '../../src/app/session-provider';
import { SettingsProfilePage } from '../../src/features/settings/settings-profile-page';
import { queryClient } from '../../src/shared/query/client';

/**
 * 022 · 我的档案头像自助（spec US1 / FR-003 / FR-006）：
 * - 预置点选 → PATCH /api/profile/avatar { avatar, expectedVersion }（CAS）；
 * - 成功后调用 session.refresh()（顶栏即时同步），并且不改写其他档案；
 * - 上传成功 → 先 POST /api/profile/avatar/upload，再把返回 URL 作为 avatar PATCH；
 * - PATCH 409 → 页面就地 role=alert 文案，保持原头像；
 * - 普通成员（非主档案）同样可编辑（自助面不依赖管理权限）。
 */

interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

let fetchCalls: FetchCall[] = [];
let patchStatus = 200;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function installFetchRouter(): void {
  fetchCalls = [];
  patchStatus = 200;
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

      if (path === '/api/profile/avatar/upload' && method === 'POST') {
        return jsonResponse({ url: '/api/public/media/custom-avatars/u-9.webp', filename: 'u-9.webp' });
      }
      if (path === '/api/profile/avatar' && method === 'PATCH') {
        if (patchStatus === 409) {
          return jsonResponse(
            { type: 'about:blank', title: 'Version Conflict', status: 409, code: 'VERSION_CONFLICT', detail: '目标数据已被其他操作修改，请刷新后重试' },
            409,
          );
        }
        const next = body as { avatar: string | null; expectedVersion: number };
        return jsonResponse({ avatar: next.avatar, version: next.expectedVersion + 1 });
      }
      if (path === '/api/auth/session') {
        return jsonResponse({});
      }
      return jsonResponse({});
    }),
  );
}

function createSession(isMain: boolean, avatar: string | null): AccountSession {
  return {
    sessionId: 'session-profile-avatar',
    account: { id: 'acc-1', username: 'member', role: 'admin' },
    activeProfile: {
      id: isMain ? 'profile-main' : 'profile-sub',
      name: '小明',
      avatar,
      type: 'adult',
      isDefault: false,
      isMain,
      pinProtected: false,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      version: 7,
    },
    expiresAt: '2026-12-31T23:59:59Z',
    householdId: 'house-1',
    bootstrapRequired: false,
    profileContextVersion: 1,
  };
}

function mockSession(isMain: boolean, avatar: string | null) {
  const refresh = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(sessionModule, 'useOptionalSession').mockReturnValue({
    status: 'authenticated',
    session: createSession(isMain, avatar),
    needsReselection: false,
    personalCacheKey: 'k-1',
    refresh,
    applySession: vi.fn(),
    logout: vi.fn(),
  });
  return { refresh };
}

function renderPage(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings/profile']}>
        <SettingsProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('022 · 我的档案头像自助', () => {
  beforeEach(() => {
    queryClient.clear();
    installFetchRouter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('普通成员点选预置 → CAS PATCH 当前档案，成功后刷新会话（顶栏同步）', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, null);
    renderPage();

    await user.click(screen.getByRole('radio', { name: '猫咪头像' }));

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    const patch = fetchCalls.find((call) => call.path === '/api/profile/avatar' && call.method === 'PATCH');
    expect(patch?.body).toEqual({ avatar: 'preset:cat', expectedVersion: 7 });
  });

  it('上传本地图片 → 先上传拿同源 URL，再以该 URL PATCH', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(true, null);
    renderPage();

    const file = new File(['x'], 'me.webp', { type: 'image/webp' });
    await user.upload(screen.getByTestId('avatar-file-input'), file);

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    const upload = fetchCalls.find((call) => call.path === '/api/profile/avatar/upload');
    expect(upload?.method).toBe('POST');
    expect(upload?.body).toMatchObject({ filename: 'me.webp' });
    expect(String((upload?.body as { data: string }).data)).toMatch(/^data:image\/webp;base64,/);

    const patch = fetchCalls.find((call) => call.path === '/api/profile/avatar' && call.method === 'PATCH');
    expect(patch?.body).toEqual({ avatar: '/api/public/media/custom-avatars/u-9.webp', expectedVersion: 7 });
  });

  it('清除自定义头像 → PATCH avatar: null（回落首字）', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, '/api/public/media/custom-avatars/old.png');
    renderPage();

    await user.click(screen.getByRole('button', { name: /清除头像/ }));

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
    const patch = fetchCalls.find((call) => call.path === '/api/profile/avatar' && call.method === 'PATCH');
    expect(patch?.body).toEqual({ avatar: null, expectedVersion: 7 });
  });

  it('版本冲突 409 → 就地 role=alert，不刷新会话（保留原头像）', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, 'preset:dog');
    patchStatus = 409;
    renderPage();

    await user.click(screen.getByRole('radio', { name: '火箭头像' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('已被其他操作修改');
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByTestId('profile-avatar')).toHaveAttribute('data-avatar-kind', 'preset');
  });

  it('主管理员同样看到可编辑头像（自助面不区分角色）', () => {
    mockSession(true, 'preset:star');
    renderPage();

    expect(screen.getByTestId('avatar-picker')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '星星头像' })).toBeChecked();
    expect(screen.getByRole('button', { name: /上传本地图片/ })).toBeInTheDocument();
  });

  it('连续两次改头像：第二次 CAS 用上一次回包的新 version（不因会话刷新滞后而 409）', async () => {
    const user = userEvent.setup();
    // 会话 refresh 不改变 mock 中的 profile.version（模拟刷新尚未回填的真实时序）
    mockSession(false, null);
    renderPage();

    await user.click(screen.getByRole('radio', { name: '猫咪头像' }));
    await waitFor(() => {
      expect(fetchCalls.filter((call) => call.path === '/api/profile/avatar')).toHaveLength(1);
    });

    await user.click(screen.getByRole('radio', { name: '小狗头像' }));
    await waitFor(() => {
      expect(fetchCalls.filter((call) => call.path === '/api/profile/avatar')).toHaveLength(2);
    });

    const patches = fetchCalls.filter((call) => call.path === '/api/profile/avatar');
    expect(patches[0]?.body).toEqual({ avatar: 'preset:cat', expectedVersion: 7 });
    expect(patches[1]?.body).toEqual({ avatar: 'preset:dog', expectedVersion: 8 });
    // 第二次成功后才算完成：页面无错误提示
    expect(screen.queryByRole('alert')).toBeNull();
  });
});