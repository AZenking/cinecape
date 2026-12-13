import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSession } from '../../src/app/session-types';
import * as sessionModule from '../../src/app/session-provider';
import { SettingsProfilePage } from '../../src/features/settings/settings-profile-page';
import { queryClient } from '../../src/shared/query/client';

interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

let fetchCalls: FetchCall[] = [];
let patchStatus = 200;
let uploadOverride: (() => Promise<Response>) | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

function installFetchRouter(): void {
  fetchCalls = [];
  patchStatus = 200;
  uploadOverride = null;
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
        if (uploadOverride !== null) {
          return uploadOverride();
        }
        return jsonResponse({ url: '/api/public/media/custom-avatars/u-9.webp', filename: 'u-9.webp' });
      }
      if (path === '/api/profile/avatar' && method === 'PATCH') {
        if (patchStatus === 409) {
          return jsonResponse(
            {
              type: 'about:blank',
              title: 'Version Conflict',
              status: 409,
              code: 'VERSION_CONFLICT',
              detail: '目标数据已被其他操作修改，请刷新后重试',
            },
            409,
          );
        }
        const next = body as { avatar: string | null; expectedVersion: number };
        return jsonResponse({ avatar: next.avatar, version: next.expectedVersion + 1 });
      }
      if (path.endsWith('/policy') && method === 'GET') {
        return jsonResponse({
          profileId: 'profile-main',
          maxContentLevel: 18,
          allowUnrated: true,
          allowedMediaIds: [],
          blockedMediaIds: [],
          allowedChannelIds: [],
          version: 1,
          updatedAt: '2026-01-01T00:00:00Z',
        });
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

function avatarPatches(): FetchCall[] {
  return fetchCalls.filter((call) => call.path === '/api/profile/avatar' && call.method === 'PATCH');
}

describe('022 · 我的档案头像自助（Modal 弹层流）', () => {
  beforeEach(() => {
    queryClient.clear();
    installFetchRouter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('普通成员打开弹层点选预置并保存 → CAS PATCH 当前档案，成功后刷新会话并关闭弹层', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, null);
    renderPage();

    expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');
    expect(modal).toBeInTheDocument();
    expect(within(modal).getByTestId('profile-avatar-save')).toBeDisabled();

    await user.click(within(modal).getByRole('radio', { name: '猫咪头像' }));
    expect(avatarPatches()).toHaveLength(0);
    expect(within(modal).getByTestId('profile-avatar-save')).toBeEnabled();

    await user.click(within(modal).getByTestId('profile-avatar-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(avatarPatches()).toHaveLength(1);
    expect(avatarPatches()[0]?.body).toEqual({ avatar: 'preset:cat', expectedVersion: 7 });
    expect(within(screen.getByTestId('profile-hero')).getByTestId('profile-avatar')).toHaveAttribute(
      'data-avatar-kind',
      'preset',
    );
  });

  it('上传本地图片 → 先 POST 上传拿同源 URL，点击保存再 PATCH', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(true, null);
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');

    const file = new File(['x'], 'me.webp', { type: 'image/webp' });
    await user.upload(within(modal).getByTestId('avatar-file-input'), file);

    await waitFor(() => {
      expect(fetchCalls.some((call) => call.path === '/api/profile/avatar/upload')).toBe(true);
    });
    expect(avatarPatches()).toHaveLength(0);

    const upload = fetchCalls.find((call) => call.path === '/api/profile/avatar/upload');
    expect(upload?.method).toBe('POST');
    expect(upload?.body).toMatchObject({
      filename: 'me.webp',
      data: expect.stringMatching(/^data:image\/webp;base64,/),
    });

    await user.click(within(modal).getByTestId('profile-avatar-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(avatarPatches()[0]?.body).toEqual({
      avatar: '/api/public/media/custom-avatars/u-9.webp',
      expectedVersion: 7,
    });
  });

  it('清除自定义头像并保存 → PATCH avatar: null（回落首字）', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, '/api/public/media/custom-avatars/old.png');
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');

    await user.click(within(modal).getByRole('button', { name: /清除头像/ }));
    expect(avatarPatches()).toHaveLength(0);

    await user.click(within(modal).getByTestId('profile-avatar-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(avatarPatches()[0]?.body).toEqual({ avatar: null, expectedVersion: 7 });
    expect(within(screen.getByTestId('profile-hero')).getByTestId('profile-avatar')).toHaveAttribute(
      'data-avatar-kind',
      'initial',
    );
  });

  it('版本冲突 409 → 弹层保持打开并就地 role=alert，不刷新会话（保留原头像）', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, 'preset:dog');
    patchStatus = 409;
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');

    await user.click(within(modal).getByRole('radio', { name: '火箭头像' }));
    await user.click(within(modal).getByTestId('profile-avatar-save'));

    expect(await within(modal).findByRole('alert')).toHaveTextContent('已被其他操作修改');
    expect(screen.getByTestId('profile-avatar-modal')).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(within(screen.getByTestId('profile-hero')).getByTestId('profile-avatar')).toHaveAttribute(
      'data-avatar-kind',
      'preset',
    );
  });

  it('点击取消关闭弹层 → 丢弃草稿、不发起 PATCH，重开后恢复初始选中', async () => {
    const user = userEvent.setup();
    const { refresh } = mockSession(false, 'preset:dog');
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');
    await user.click(within(modal).getByRole('radio', { name: '猫咪头像' }));
    await user.click(within(modal).getByTestId('profile-avatar-cancel'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(avatarPatches()).toHaveLength(0);
    expect(refresh).not.toHaveBeenCalled();

    // 重开后草稿已卸载复位，仍为小狗头像
    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const reopened = screen.getByTestId('profile-avatar-modal');
    expect(within(reopened).getByRole('radio', { name: '小狗头像' })).toBeChecked();
    expect(within(reopened).getByTestId('profile-avatar-save')).toBeDisabled();
  });

  it('按 Escape 关闭弹层 → 丢弃草稿、不发起 PATCH', async () => {
    const user = userEvent.setup();
    mockSession(false, 'preset:dog');
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');
    await user.click(within(modal).getByRole('radio', { name: '火箭头像' }));

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(avatarPatches()).toHaveLength(0);
  });

  it('主管理员同样可通过右下角按钮打开头像弹层并查看当前预置', async () => {
    const user = userEvent.setup();
    mockSession(true, 'preset:star');
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');

    expect(within(modal).getByTestId('avatar-picker')).toBeInTheDocument();
    expect(within(modal).getByRole('radio', { name: '星星头像' })).toBeChecked();
    expect(within(modal).getByRole('button', { name: /上传本地图片/ })).toBeInTheDocument();
    expect(within(modal).getByTestId('profile-avatar-save')).toBeDisabled();
  });

  it('连续两次改头像：第二次 CAS 用上一次回包的新 version（不因会话刷新滞后而 409）', async () => {
    const user = userEvent.setup();
    // 会话 refresh 不改变 mock 中的 profile.version（模拟刷新尚未回填的真实时序）
    mockSession(false, null);
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const firstModal = screen.getByTestId('profile-avatar-modal');
    await user.click(within(firstModal).getByRole('radio', { name: '猫咪头像' }));
    await user.click(within(firstModal).getByTestId('profile-avatar-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const secondModal = screen.getByTestId('profile-avatar-modal');
    expect(within(secondModal).getByRole('radio', { name: '猫咪头像' })).toBeChecked();
    await user.click(within(secondModal).getByRole('radio', { name: '小狗头像' }));
    await user.click(within(secondModal).getByTestId('profile-avatar-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });

    const patches = avatarPatches();
    expect(patches).toHaveLength(2);
    expect(patches[0]?.body).toEqual({ avatar: 'preset:cat', expectedVersion: 7 });
    expect(patches[1]?.body).toEqual({ avatar: 'preset:dog', expectedVersion: 8 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('图片上传在途时禁止取消或 Escape 关闭弹层；上传失败复位后可正常关闭', async () => {
    const user = userEvent.setup();
    const deferred: { reject?: (reason: Error) => void } = {};
    uploadOverride = () =>
      new Promise<Response>((_resolve, reject) => {
        deferred.reject = reject;
      });

    mockSession(false, null);
    renderPage();

    await user.click(screen.getByTestId('profile-avatar-edit-trigger'));
    const modal = screen.getByTestId('profile-avatar-modal');
    const file = new File(['x'], 'pending.webp', { type: 'image/webp' });
    await user.upload(within(modal).getByTestId('avatar-file-input'), file);

    await waitFor(() => {
      expect(fetchCalls.some((call) => call.path === '/api/profile/avatar/upload')).toBe(true);
    });

    const cancelButton = within(modal).getByTestId('profile-avatar-cancel');
    const saveButton = within(modal).getByTestId('profile-avatar-save');
    expect(cancelButton).toBeDisabled();
    expect(saveButton).toBeDisabled();

    await user.click(cancelButton);
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('profile-avatar-modal')).toBeInTheDocument();

    deferred.reject?.(new Error('network error'));

    await waitFor(() => {
      expect(within(modal).getByTestId('profile-avatar-cancel')).toBeEnabled();
    });
    expect(within(modal).getByTestId('avatar-picker-error')).toHaveTextContent('头像上传失败，请重试');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('profile-avatar-modal')).toBeNull();
    });
    expect(avatarPatches()).toHaveLength(0);
  });
});
