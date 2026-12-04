import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdentityMenu } from '../../../src/features/profiles/identity-menu';
import * as sessionModule from '../../../src/app/session-provider';
import * as authModule from '../../../src/app/action-coordinator';
import type { AccountSession } from '../../../src/app/session-types';
import type { AuthActionApi } from '../../../src/app/action-coordinator';
import { PERSONAL_PREFS_ENABLED } from '../../../src/shared/feature-flags';

function createSession(isMain: boolean, avatar: string | null = null): AccountSession {
  return {
    sessionId: 'session-identity-menu-test',
    account: { id: 'acc-1', username: 'testuser', role: 'owner' },
    activeProfile: {
      id: isMain ? 'profile-main' : 'profile-sub',
      name: isMain ? '主管理员' : '家庭成员',
      avatar,
      type: 'adult',
      isDefault: isMain,
      isMain,
      pinProtected: isMain,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      version: 1,
    },
    expiresAt: '2026-12-31T23:59:59Z',
    householdId: 'house-1',
    bootstrapRequired: false,
    profileContextVersion: 1,
  };
}

function mockAuthAction(): AuthActionApi {
  return {
    isOpen: false,
    step: 'idle',
    startLogin: vi.fn(),
    startProfileSelection: vi.fn(),
    startSettings: vi.fn(),
    cancel: vi.fn(),
  };
}

/** 主管理员/普通成员双角色共 用例:菜单项 → startSettings 目标路径契约 */
const NAV_CASES = [
  { isMain: true, settingsTarget: '/settings/account' },
  {
    isMain: false,
    settingsTarget: PERSONAL_PREFS_ENABLED ? '/settings/playback' : '/settings/profile',
  },
] as const;

describe('顶栏身份菜单 · 设置入口', () => {
  for (const { isMain, settingsTarget } of NAV_CASES) {
    it(`${isMain ? '主管理员' : '普通成员'}通过「设置」进入 ${settingsTarget}`, async () => {
      const user = userEvent.setup();
      const auth = mockAuthAction();
      vi.spyOn(authModule, 'useOptionalAuthAction').mockReturnValue(auth);

      vi.spyOn(sessionModule, 'useOptionalSession').mockReturnValue({
        status: 'authenticated',
        session: createSession(isMain),
        needsReselection: false,
        personalCacheKey: `k-${String(isMain)}`,
        refresh: vi.fn(),
        applySession: vi.fn(),
        logout: vi.fn(),
      });

      render(
        <MemoryRouter initialEntries={['/']}>
          <IdentityMenu />
        </MemoryRouter>,
      );

      // 触发器 = 头像 + 档案名
      const trigger = screen.getByText(isMain ? '主管理员' : '家庭成员');
      await user.click(trigger);

      expect(screen.queryByRole('menuitem', { name: '我的档案' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('menuitem', { name: '设置' }));
      expect(auth.startSettings).toHaveBeenCalledWith(settingsTarget);
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('022:顶栏头像按 profile.avatar 渲染预置图标（可读名仍由相邻姓名承担）', () => {
    vi.spyOn(authModule, 'useOptionalAuthAction').mockReturnValue(mockAuthAction());
    vi.spyOn(sessionModule, 'useOptionalSession').mockReturnValue({
      status: 'authenticated',
      session: createSession(true, 'preset:cat'),
      needsReselection: false,
      personalCacheKey: 'k-avatar',
      refresh: vi.fn(),
      applySession: vi.fn(),
      logout: vi.fn(),
    });

    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <IdentityMenu />
      </MemoryRouter>,
    );

    const avatar = screen.getByTestId('profile-avatar');
    expect(avatar).toHaveAttribute('data-avatar-kind', 'preset');
    expect(container.querySelector('svg.lucide-cat')).not.toBeNull();
    // 装饰性：不重复朗读姓名
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
  });
});
