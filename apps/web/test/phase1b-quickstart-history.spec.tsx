import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { ActionCoordinator } from '../src/app/action-coordinator';
import { SessionProvider } from '../src/app/session-provider';
import { HomePersonalArea } from '../src/features/home/personal-area';
import { HistoryCard } from '../src/features/history/history-card';
import type { HistoryItem } from '../src/features/history/history-api';
import { queryClient } from '../src/shared/query/client';
import { createQueryWrapper, createTestQueryClient } from './helpers/query-test-utils';
import type { QuickStartEntry } from '../src/shared/query/phase1a-hooks';
import type { FavoriteChannelItem } from '../src/features/favorites/favorites-api';
import '@testing-library/jest-dom/vitest';

/**
 * Phase 1B 前端测试:QuickStartBar / HistoryCard 一键续播 / 策略角标。
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function problemResponse(status: number, code: string): Response {
  return new Response(JSON.stringify({ status, code, title: code }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

function authenticatedFetchMocks({
  entries = [{ type: 'channel', id: 'ch-1', label: '频道1' }],
  favorites = [],
  history = [],
}: { entries?: QuickStartEntry[]; favorites?: FavoriteChannelItem[]; history?: HistoryItem[] } = {}): void {
  let snapshot = { entries, version: 1, updatedAt: '2026-01-01T00:00:00.000Z' };
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/setup/status')) return jsonResponse({ initialized: true });
    if (url.endsWith('/auth/session')) {
      return jsonResponse({
        sessionId: 'session-1',
        account: { id: 'acc-1', username: 'admin', role: 'owner' },
        activeProfile: {
          id: 'profile-a', name: '妈妈', avatar: null, type: 'adult',
          isDefault: true, isMain: true, pinProtected: false,
          status: 'active', createdAt: '2026-10-26T00:00:00.000Z', version: 1,
        },
        expiresAt: '2026-11-26T00:00:00.000Z',
        householdId: 'hh-1',
        profileContextVersion: 1,
      });
    }
    if (url.endsWith('/me/quick-start')) {
      if (init?.method === 'PUT') {
        const command = JSON.parse(String(init.body)) as { entries: QuickStartEntry[]; expectedVersion: number };
        if (command.expectedVersion !== snapshot.version) return problemResponse(409, 'VERSION_CONFLICT');
        snapshot = { ...snapshot, entries: command.entries, version: snapshot.version + 1 };
      }
      return jsonResponse(snapshot);
    }
    if (url.includes('/me/favorites/channels')) {
      return jsonResponse({ items: favorites, nextCursor: null });
    }
    if (url.includes('/me/history')) {
      return jsonResponse({ items: history, nextCursor: null });
    }
    if (url.endsWith('/public/context')) {
      return jsonResponse({ initialized: true, now: '2026-01-01T00:00:00.000Z' });
    }
    return problemResponse(404, 'NOT_FOUND');
  });
}

function guestFetchMocks(): void {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/setup/status')) return jsonResponse({ initialized: true });
    if (url.endsWith('/auth/session')) return problemResponse(401, 'SESSION_INVALID');
    if (url.endsWith('/public/context')) {
      return jsonResponse({ initialized: true, now: '2026-01-01T00:00:00.000Z' });
    }
    return problemResponse(404, 'NOT_FOUND');
  });
}

let fetchMock: Mock;

beforeEach(() => {
  queryClient.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function LocationProbe(): ReactNode {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname}{search}</output>;
}

function renderHome(): void {
  render(
    <MemoryRouter>
      <SessionProvider>
        <ActionCoordinator>
          <HomePersonalArea />
          <LocationProbe />
        </ActionCoordinator>
      </SessionProvider>
    </MemoryRouter>,
    { wrapper: createQueryWrapper(queryClient) },
  );
}

/* ------------------------------------------------------------------ */
/* QuickStartBar                                                        */
/* ------------------------------------------------------------------ */

describe('QuickStartBar', () => {
  it('已选档时渲染快捷入口', async () => {
    authenticatedFetchMocks();
    renderHome();

    await waitFor(() => {
      expect(screen.getByTestId('quick-start-bar')).toBeDefined();
    }, { timeout: 5000 });
    expect(screen.getByText('频道1')).toBeDefined();
  });

  const favorite: FavoriteChannelItem = {
    media: {
      id: 'ch-1', title: '频道1', type: 'channel', availability: 'available',
      description: null, contentLevel: null, posterRef: null,
    },
    current: null,
    next: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('从收藏卡片固定和取消固定，空栏提供提示', async () => {
    authenticatedFetchMocks({ entries: [], favorites: [favorite] });
    renderHome();
    const bar = await screen.findByTestId('quick-start-bar');
    expect(within(bar).getByText('可从下方卡片固定常用内容。')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: '固定到快速启动 频道1' }));
    expect(await within(bar).findByRole('button', { name: '播放 频道1' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '取消固定 频道1' }));
    expect(await within(bar).findByText('可从下方卡片固定常用内容。')).toBeInTheDocument();

    const saves = fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith('/me/quick-start') && init?.method === 'PUT')
      .map(([, init]) => JSON.parse(String(init.body)));
    expect(saves).toEqual([
      { entries: [{ id: 'ch-1', type: 'channel', label: '频道1', posterRef: null }], expectedVersion: 1 },
      { entries: [], expectedVersion: 2 },
    ]);
  });

  it('已有 8 项时禁用新固定', async () => {
    const entries: QuickStartEntry[] = Array.from({ length: 8 }, (_, i) => ({
      type: 'channel', id: `other-${i}`, label: `其他频道 ${i}`,
    }));
    authenticatedFetchMocks({ entries, favorites: [favorite] });
    renderHome();
    expect(await screen.findByRole('button', { name: '固定到快速启动 频道1' })).toBeDisabled();
    expect(screen.getAllByTestId('quick-start-item')).toHaveLength(8);
  });

  it('前移、后移后可用 SPA 导航打开分类', async () => {
    authenticatedFetchMocks({
      entries: [
        { type: 'channel', id: 'ch-1', label: '频道1' },
        { type: 'category', id: 'cat/1', label: '分类1' },
      ],
    });
    renderHome();
    const bar = await screen.findByTestId('quick-start-bar');
    const items = () => within(bar).getAllByTestId('quick-start-item');
    fireEvent.click(within(bar).getByRole('button', { name: '分类1 前移' }));
    await waitFor(() => expect(items()[0]).toHaveTextContent('分类1'));
    fireEvent.click(within(bar).getByRole('button', { name: '分类1 后移' }));
    await waitFor(() => expect(items()[0]).toHaveTextContent('频道1'));

    const originalHref = window.location.href;
    fireEvent.click(within(bar).getByRole('button', { name: '查看分类 分类1' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/vod?type=category&categoryId=cat%2F1');
    expect(window.location.href).toBe(originalHref);
    expect(screen.getByTestId('quick-start-bar')).toBe(bar);
  });

  it('游客不渲染个人区', async () => {
    guestFetchMocks();
    renderHome();

    await waitFor(() => {
      expect(screen.queryByTestId('home-personal-area')).toBeNull();
    }, { timeout: 3000 });
  });
});

/* ------------------------------------------------------------------ */
/* HistoryCard 一键续播                                                   */
/* ------------------------------------------------------------------ */

describe('HistoryCard 一键续播', () => {
  const historyItem: HistoryItem = {
    media: {
      id: 'm-1',
      title: '测试影片',
      type: 'movie',
      availability: 'available',
      description: '',
      contentLevel: 0,
      posterRef: null,
    },
    lastViewedAt: '2026-01-01T00:00:00.000Z',
    positionSeconds: 120,
    durationSeconds: 3600,
    canResume: true,
    completed: false,
    revision: 1,
    lineLabel: null,
    episodeLabel: null,
    resumeReason: null,
    resumeConfidence: 'none',
  };

  it('渲染继续观看按钮(有进度时)', () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/setup/status')) return jsonResponse({ initialized: true });
      if (url.endsWith('/auth/session')) {
        return jsonResponse({
          sessionId: 's-1',
          account: { id: 'a-1', username: 'test', role: 'owner' },
          activeProfile: { id: 'p-1', name: 'T', avatar: null, type: 'adult', isDefault: true, isMain: true, pinProtected: false, status: 'active', createdAt: '2026-01-01T00:00:00.000Z', version: 1 },
          expiresAt: '2027-01-01T00:00:00.000Z',
          householdId: 'hh-1',
          profileContextVersion: 1,
        });
      }
      return problemResponse(404, 'NOT_FOUND');
    });
    render(
      <MemoryRouter>
        <SessionProvider>
          <ActionCoordinator>
            <HistoryCard item={historyItem} showPlayActions />
          </ActionCoordinator>
        </SessionProvider>
      </MemoryRouter>,
    );

    const playArea = screen.getByTestId('history-card-play');
    expect(playArea).toBeDefined();
    expect(playArea.textContent).toContain('继续观看');
  });

  it('保留详情次级入口(链接到 /media/:id)', () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/setup/status')) return jsonResponse({ initialized: true });
      if (url.endsWith('/auth/session')) {
        return jsonResponse({
          sessionId: 's-1',
          account: { id: 'a-1', username: 'test', role: 'owner' },
          activeProfile: { id: 'p-1', name: 'T', avatar: null, type: 'adult', isDefault: true, isMain: true, pinProtected: false, status: 'active', createdAt: '2026-01-01T00:00:00.000Z', version: 1 },
          expiresAt: '2027-01-01T00:00:00.000Z',
          householdId: 'hh-1',
          profileContextVersion: 1,
        });
      }
      return problemResponse(404, 'NOT_FOUND');
    });
    render(
      <MemoryRouter>
        <SessionProvider>
          <ActionCoordinator>
            <HistoryCard item={historyItem} showPlayActions />
          </ActionCoordinator>
        </SessionProvider>
      </MemoryRouter>,
    );

    const detailLink = screen.getByTestId('history-card-detail-link');
    expect(detailLink).toBeDefined();
    expect(detailLink.getAttribute('href')).toBe('/media/m-1');
  });

  it('历史分区启用时可固定媒体', async () => {
    authenticatedFetchMocks({ entries: [], history: [historyItem] });
    renderHome();
    const history = await screen.findByRole('region', { name: '点播观看历史' });
    fireEvent.click(await within(history).findByRole('button', { name: '固定到快速启动 测试影片' }));
    const bar = screen.getByTestId('quick-start-bar');
    expect(await within(bar).findByRole('button', { name: '播放 测试影片' })).toBeInTheDocument();
    expect(within(history).getByRole('button', { name: '取消固定 测试影片' })).toBeEnabled();
  });

  it('播放区续播，详情按钮独立跳转到媒体详情', async () => {
    authenticatedFetchMocks();
    render(
      <MemoryRouter>
        <SessionProvider>
          <ActionCoordinator>
            <HistoryCard item={historyItem} />
            <LocationProbe />
          </ActionCoordinator>
        </SessionProvider>
      </MemoryRouter>,
      { wrapper: createQueryWrapper(createTestQueryClient()) },
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/session$/), expect.anything()));
    fireEvent.click(screen.getByTestId('history-card-play'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/playback\/resolve$/),
      expect.objectContaining({ body: JSON.stringify({ mediaId: 'm-1', startMode: 'resume' }) }),
    ));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/);

    fireEvent.click(screen.getByTestId('history-card-detail-btn'));
    expect(screen.getByTestId('location')).toHaveTextContent('/media/m-1');
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/playback/resolve'))).toHaveLength(1);
  });

  it('不可用媒体播放区域被禁用', () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/setup/status')) return jsonResponse({ initialized: true });
      if (url.endsWith('/auth/session')) {
        return jsonResponse({
          sessionId: 's-1',
          account: { id: 'a-1', username: 'test', role: 'owner' },
          activeProfile: { id: 'p-1', name: 'T', avatar: null, type: 'adult', isDefault: true, isMain: true, pinProtected: false, status: 'active', createdAt: '2026-01-01T00:00:00.000Z', version: 1 },
          expiresAt: '2027-01-01T00:00:00.000Z',
          householdId: 'hh-1',
          profileContextVersion: 1,
        });
      }
      return problemResponse(404, 'NOT_FOUND');
    });
    const unavailable = { ...historyItem, media: { ...historyItem.media, availability: 'unavailable' as const } };

    render(
      <MemoryRouter>
        <SessionProvider>
          <ActionCoordinator>
            <HistoryCard item={unavailable} showPlayActions />
          </ActionCoordinator>
        </SessionProvider>
      </MemoryRouter>,
    );

    const playArea = screen.getByTestId('history-card-play');
    expect(playArea).toBeDefined();
    expect(playArea.hasAttribute('disabled')).toBe(true);
  });
});