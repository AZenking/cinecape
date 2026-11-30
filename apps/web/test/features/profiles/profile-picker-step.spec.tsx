import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sessionModule from '../../../src/app/session-provider';
import type { AccountSession, ProfileSummary } from '../../../src/app/session-types';
import {
  describeProfileCard,
  ProfilePickerStep,
} from '../../../src/features/profiles/profile-picker-step';
import * as profilesApi from '../../../src/features/profiles/profiles-api';
import { FetchApiError } from '../../../src/shared/fetch';

function createProfile(overrides: Partial<ProfileSummary> = {}): ProfileSummary {
  return {
    id: 'profile-1',
    name: '妈妈',
    avatar: null,
    type: 'adult',
    isDefault: false,
    isMain: false,
    pinProtected: false,
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

function createSessionWithActiveProfile(profile: ProfileSummary | null): AccountSession {
  return {
    sessionId: 'session-picker-test',
    account: { id: 'acc-1', username: 'owner', role: 'owner' },
    activeProfile: profile,
    expiresAt: '2026-12-31T23:59:59Z',
    householdId: 'house-1',
    bootstrapRequired: false,
    profileContextVersion: 1,
  };
}

describe('describeProfileCard', () => {
  it('按角色/状态/当前激活态推导卡片元数据', () => {
    const main = createProfile({ id: 'p-main', name: 'alice', isMain: true });
    const child = createProfile({ id: 'p-child', name: '儿童档案', type: 'child' });
    const adult = createProfile({ id: 'p-adult', name: '  爸爸  ', type: 'adult' });
    const disabled = createProfile({
      id: 'p-disabled',
      name: '   ',
      isMain: true,
      status: 'disabled',
    });

    expect(describeProfileCard(main, 'p-main')).toEqual({
      disabled: false,
      isCurrent: true,
      roleColor: 'accent',
      roleLabel: '主档案',
      badgeText: '主档案',
      initial: 'A',
    });
    expect(describeProfileCard(main, 'other')).toMatchObject({
      isCurrent: false,
      roleLabel: '主档案',
      badgeText: '主档案',
    });
    expect(describeProfileCard(child, null)).toEqual({
      disabled: false,
      isCurrent: false,
      roleColor: 'warning',
      roleLabel: '儿童',
      badgeText: '儿童',
      initial: '儿',
    });
    expect(describeProfileCard(adult, null)).toEqual({
      disabled: false,
      isCurrent: false,
      roleColor: 'default',
      roleLabel: '成人',
      badgeText: '成人',
      initial: '爸',
    });
    expect(describeProfileCard(disabled, 'p-disabled')).toEqual({
      disabled: true,
      isCurrent: false,
      roleColor: 'accent',
      roleLabel: '主档案',
      badgeText: '已停用',
      initial: 'P',
    });
  });

  it('首字提取按字素簇切分，不撕裂 Emoji 代理对与 ZWJ 组合', () => {
    const isWellFormed = (value: string): boolean => {
      const candidate = value as string & { isWellFormed?: () => boolean };
      if (typeof candidate.isWellFormed === 'function') {
        return candidate.isWellFormed();
      }
      return encodeURIComponent(value).length >= 0;
    };

    const emojiProfile = createProfile({ id: 'p-emoji', name: '😀阿' });
    const zwjProfile = createProfile({ id: 'p-zwj', name: '👨‍👩‍👧‍👦家' });
    const blankProfile = createProfile({ id: 'p-blank', name: ' \t\n ' });

    const emojiMeta = describeProfileCard(emojiProfile, null);
    expect(emojiMeta.initial).toBe('😀');
    expect(isWellFormed(emojiMeta.initial)).toBe(true);

    const zwjMeta = describeProfileCard(zwjProfile, null);
    expect(zwjMeta.initial).toBe('👨‍👩‍👧‍👦');
    expect(isWellFormed(zwjMeta.initial)).toBe(true);

    expect(describeProfileCard(blankProfile, null).initial).toBe('P');
  });
});

describe('ProfilePickerStep', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('加载态 → 横向头像磁贴选档：支持直接选档、PIN 档案透传 onPick、当前档案标注与停用拦截', async () => {
    const user = userEvent.setup();
    const mainProfile = createProfile({
      id: 'p-main',
      name: '妈妈',
      isMain: true,
      pinProtected: true,
    });
    const childProfile = createProfile({
      id: 'p-child',
      name: '小宝',
      type: 'child',
      avatar: 'https://example.invalid/avatar-child.png',
      pinProtected: false,
    });
    const disabledProfile = createProfile({
      id: 'p-disabled',
      name: '访客',
      type: 'adult',
      pinProtected: true,
      status: 'disabled',
    });

    let resolveProfiles: ((items: ProfileSummary[]) => void) | null = null;
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockImplementation(
      () =>
        new Promise<ProfileSummary[]>((resolve) => {
          resolveProfiles = resolve;
        }),
    );
    vi.spyOn(sessionModule, 'useOptionalSession').mockReturnValue({
      status: 'authenticated',
      session: createSessionWithActiveProfile(mainProfile),
      needsReselection: false,
      personalCacheKey: 'house-1:p-main:1',
      refresh: vi.fn(),
      applySession: vi.fn(),
      logout: vi.fn(),
    });

    const onPick = vi.fn();
    const onCancel = vi.fn();
    render(<ProfilePickerStep onPick={onPick} onCancel={onCancel} />);

    // 加载态语义与文案保持不变
    const loadingText = screen.getByText('正在加载档案…');
    expect(loadingText).toBeInTheDocument();
    expect(loadingText.closest('[role="status"]')).not.toBeNull();

    await act(async () => {
      resolveProfiles?.([mainProfile, childProfile, disabledProfile]);
    });

    const list = await screen.findByRole('list', { name: '档案列表' });
    expect(list).toBeInTheDocument();

    // 兼容现有 E2E 选择器：按钮可访问名包含档案名、角色/状态、需要 PIN 与当前档案，且不含首字母污染
    const mainBtn = screen.getByRole('button', { name: /妈妈/ });
    expect(mainBtn).toHaveAccessibleName(/主档案/);
    expect(mainBtn).toHaveAccessibleName(/需要 PIN/);
    expect(mainBtn).toHaveAccessibleName(/当前档案/);
    expect(mainBtn).not.toHaveAccessibleName(/妈妈妈/);
    expect(mainBtn.getAttribute('title')).toBe('妈妈');
    expect(mainBtn).toBeEnabled();

    const childBtn = screen.getByRole('button', { name: /小宝/ });
    expect(childBtn).toHaveAccessibleName(/儿童/);
    expect(childBtn).not.toHaveAccessibleName(/需要 PIN/);
    expect(childBtn).not.toHaveAccessibleName(/当前档案/);

    const disabledBtn = screen.getByRole('button', { name: /访客/ });
    expect(disabledBtn).toBeDisabled();
    expect(disabledBtn).toHaveAttribute('aria-disabled', 'true');
    expect(disabledBtn).toHaveAttribute('title', '该档案已停用,不可选择');
    expect(disabledBtn).toHaveAccessibleName(/已停用/);
    expect(disabledBtn).toHaveAccessibleName(/成人/);
    expect(disabledBtn).toHaveAccessibleName(/需要 PIN/);

    // 底部提示反映存在带锁档案
    expect(screen.getByText('点击头像切换，带锁档案需验证 PIN')).toBeInTheDocument();

    // 点击停用档案不触发 onPick
    fireEvent.click(disabledBtn);
    expect(onPick).not.toHaveBeenCalled();

    // 点击无 PIN 档案直接触发 onPick
    await user.click(childBtn);
    expect(onPick).toHaveBeenCalledWith(childProfile);

    // 点击 PIN 保护档案同样经 onPick 交给协调器进入 selectionPin
    await user.click(mainBtn);
    expect(onPick).toHaveBeenCalledWith(mainProfile);

    // 底部取消按钮触发 onCancel
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('无活跃带锁档案时底部提示切换为无锁文案', async () => {
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockResolvedValue([
      createProfile({ id: 'p-1', name: '爸爸', pinProtected: false }),
      createProfile({ id: 'p-2', name: '停用带锁', pinProtected: true, status: 'disabled' }),
    ]);

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={vi.fn()} />);

    await screen.findByRole('list', { name: '档案列表' });
    expect(screen.getByText('点击头像即可切换')).toBeInTheDocument();
  });

  it('空列表态呈现既有文案与取消操作', async () => {
    const user = userEvent.setup();
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockResolvedValue([]);
    const onCancel = vi.fn();

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={onCancel} />);

    expect(await screen.findByText('家庭内还没有档案。')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: '档案列表' })).toBeNull();

    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('失败态区分普通错误与 401，并支持重试恢复', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(profilesApi, 'fetchSelectableProfiles')
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce(new FetchApiError({ status: 401, title: 'Unauthorized' }))
      .mockResolvedValueOnce([createProfile({ id: 'p-ok', name: '主档案', isMain: true })]);

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={vi.fn()} />);

    expect(await screen.findByText('无法加载选档列表')).toBeInTheDocument();
    expect(screen.getByText('选档列表加载失败,请重试')).toBeInTheDocument();

    // 第一次重试触发 401 文案
    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('登录状态已失效,请重新登录')).toBeInTheDocument();

    // 第二次重试加载成功
    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('button', { name: /主档案/ })).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('仅在横向溢出时展示左右步进按钮，点击按 prefers-reduced-motion 滚动', async () => {
    const user = userEvent.setup();
    const items = Array.from({ length: 6 }, (_, index) =>
      createProfile({ id: `p-${String(index)}`, name: `成员${String(index + 1)}` }),
    );
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockResolvedValue(items);

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={vi.fn()} />);

    const list = await screen.findByRole('list', { name: '档案列表' });
    const scroller = list.parentElement as HTMLDivElement;

    // 默认 jsdom 无溢出：不渲染左右步进按钮
    expect(screen.queryByRole('button', { name: '向左滚动档案列表' })).toBeNull();
    expect(screen.queryByRole('button', { name: '向右滚动档案列表' })).toBeNull();

    // 模拟横向溢出（scrollWidth > clientWidth, scrollLeft = 0）
    let currentScrollLeft = 0;
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 900 });
    Object.defineProperty(scroller, 'scrollLeft', {
      configurable: true,
      get: () => currentScrollLeft,
      set: (value: number) => {
        currentScrollLeft = value;
      },
    });
    const scrollByMock = vi.fn();
    scroller.scrollBy = scrollByMock;

    fireEvent(window, new Event('resize'));

    // 起点仅显示右箭头
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '向右滚动档案列表' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: '向左滚动档案列表' })).toBeNull();

    // 默认平滑滚动
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });

    await user.click(screen.getByRole('button', { name: '向右滚动档案列表' }));
    expect(scrollByMock).toHaveBeenLastCalledWith({ left: 320, behavior: 'smooth' });

    // 滚动到中间位置：左右箭头同时显示
    currentScrollLeft = 200;
    fireEvent.scroll(scroller);

    const leftBtn = await screen.findByRole('button', { name: '向左滚动档案列表' });
    expect(screen.getByRole('button', { name: '向右滚动档案列表' })).toBeInTheDocument();

    // 偏好减少动效时改为瞬时滚动
    matchMediaSpy.mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });

    await user.click(leftBtn);
    expect(scrollByMock).toHaveBeenLastCalledWith({ left: -320, behavior: 'auto' });

    // 滚到最右端：隐藏右箭头，仅保留左箭头
    currentScrollLeft = 500;
    fireEvent.scroll(scroller);

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '向右滚动档案列表' })).toBeNull(),
    );
    expect(screen.getByRole('button', { name: '向左滚动档案列表' })).toBeInTheDocument();
  });

  it('停用的带锁儿童档案在可访问名中同时保留已停用、角色与需要 PIN', async () => {
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockResolvedValue([
      createProfile({
        id: 'p-disabled-child',
        name: '成员3',
        type: 'child',
        pinProtected: true,
        status: 'disabled',
      }),
    ]);

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={vi.fn()} />);

    const disabledChildBtn = await screen.findByRole('button', { name: /成员3/ });
    expect(disabledChildBtn).toBeDisabled();
    expect(disabledChildBtn).toHaveAccessibleName(/已停用/);
    expect(disabledChildBtn).toHaveAccessibleName(/儿童/);
    expect(disabledChildBtn).toHaveAccessibleName(/需要 PIN/);
  });

  it('聚焦中的左右步进按钮到达滚动边界卸载时，焦点平滑落到列表内可用档案而非 BODY', async () => {
    const items = Array.from({ length: 6 }, (_, index) =>
      createProfile({ id: `p-${String(index)}`, name: `成员${String(index + 1)}` }),
    );
    vi.spyOn(profilesApi, 'fetchSelectableProfiles').mockResolvedValue(items);

    render(<ProfilePickerStep onPick={vi.fn()} onCancel={vi.fn()} />);

    const list = await screen.findByRole('list', { name: '档案列表' });
    const scroller = list.parentElement as HTMLDivElement;

    let currentScrollLeft = 0;
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 900 });
    Object.defineProperty(scroller, 'scrollLeft', {
      configurable: true,
      get: () => currentScrollLeft,
      set: (value: number) => {
        currentScrollLeft = value;
      },
    });

    fireEvent(window, new Event('resize'));

    // 右箭头聚焦时滚到最右端卸载，焦点应转移到列表内的可用档案按钮
    const rightBtn = await screen.findByRole('button', { name: '向右滚动档案列表' });
    act(() => {
      rightBtn.focus();
    });
    expect(document.activeElement).toBe(rightBtn);

    currentScrollLeft = 500;
    fireEvent.scroll(scroller);

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '向右滚动档案列表' })).toBeNull(),
    );
    expect(document.activeElement).not.toBe(document.body);
    expect(list.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe('BUTTON');
    expect(document.activeElement).not.toBeDisabled();
    expect(document.activeElement).toHaveAccessibleName(/成员6/);

    // 左箭头聚焦时滚回最左端卸载，焦点同样应转移到列表内的可用档案按钮
    const leftBtn = screen.getByRole('button', { name: '向左滚动档案列表' });
    act(() => {
      leftBtn.focus();
    });
    expect(document.activeElement).toBe(leftBtn);

    currentScrollLeft = 0;
    fireEvent.scroll(scroller);

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '向左滚动档案列表' })).toBeNull(),
    );
    expect(document.activeElement).not.toBe(document.body);
    expect(list.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe('BUTTON');
    expect(document.activeElement).not.toBeDisabled();
    expect(document.activeElement).toHaveAccessibleName(/成员1/);
  });
});
