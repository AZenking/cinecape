/**
 * Phase 2B 前端单测:GuidePage 本地关键词过滤
 *
 * 硬通过条件:
 * - 输入关键词正确过滤频道,清空恢复
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { GuideWindowDto } from '@hmp/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../src/shared/fetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/shared/fetch')>();
  return {
    ...actual,
    publicFetch: vi.fn(),
    privateFetch: vi.fn(),
  };
});

vi.mock('../src/app/action-coordinator', () => ({
  useAuthAction: () => ({ startLogin: vi.fn() }),
}));

vi.mock('../src/shared/ui/toast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/shared/ui/toast')>();
  return {
    ...actual,
    useAppToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
  };
});

vi.mock('../src/features/playback/use-play-action', () => ({
  usePlayAction: () => ({ play: vi.fn() }),
}));

vi.mock('../src/app/session-provider', () => ({
  useSession: () => ({ status: 'anonymous', session: null }),
}));

import { GuidePage } from '../src/features/epg/GuidePage';
import { publicFetch } from '../src/shared/fetch';

const publicFetchMock = publicFetch as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  // 时间锚:固定今天
  vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
});

function renderGuidePage(): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/live/guide']}>
        <GuidePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.useRealTimers());

const directory = [
  { id: 'ch1', title: 'CCTV-1', group: '央视频道' },
  { id: 'ch2', title: 'CCTV-2', group: '央视频道' },
  { id: 'ch3', title: '体育频道', group: '体育' },
];

function stubGuideResponses(): void {
  publicFetchMock.mockImplementation(async (path: string, init?: { query?: { channelIds?: string } }) => {
    if (path === '/public/guide/channels') return { channels: directory };
    if (path === '/public/guide') {
      const requestedIds = init?.query?.channelIds?.split(',');
      const channels = directory
        .filter(({ id }) => requestedIds === undefined || requestedIds.includes(id))
        .map(({ id, title }) => ({
          media: { id, title, type: 'channel' as const, posterRef: null, description: null, contentLevel: null, availability: 'available' as const },
          programmes: [],
        }));
      return {
        date: '2026-12-07', allowedDates: ['2026-12-07'], timezone: 'Asia/Shanghai',
        now: '2026-12-07T12:00:00Z', from: '2026-12-06T16:00:00Z', to: '2026-12-07T16:00:00Z',
        totalChannels: directory.length, page: 1, pageSize: 20, catalogRevision: 1, channels,
      } satisfies GuideWindowDto;
    }
    if (path === '/public/context') return { initialized: true };
    throw new Error(`Unexpected request: ${path}`);
  });
}

function renderedChannels() {
  return Array.from(screen.getByRole('region', { name: '节目墙' })
    .querySelectorAll<HTMLElement>('[data-guide-channel]'), (row) => row.dataset.guideChannel);
}

describe('Phase 2B · GuidePage 本地关键词过滤', () => {
  it('节目墙真实渲染匹配频道，空匹配时提示，清空后恢复所有频道', async () => {
    stubGuideResponses();
    renderGuidePage();
    const user = userEvent.setup();
    await waitFor(() => expect(renderedChannels()).toEqual(['ch1', 'ch2', 'ch3']));

    const filter = screen.getByRole('searchbox', { name: '过滤频道' });
    await user.type(filter, 'cctv-2');
    await waitFor(() => expect(renderedChannels()).toEqual(['ch2']));
    expect(publicFetchMock).toHaveBeenCalledWith('/public/guide', expect.objectContaining({
      query: expect.objectContaining({ channelIds: 'ch2' }),
    }));

    await user.type(filter, 'xyz');
    expect(await screen.findByText('没有符合条件的频道')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '节目墙' })).toBeNull();

    await user.clear(filter);
    await waitFor(() => expect(renderedChannels()).toEqual(['ch1', 'ch2', 'ch3']));
    expect(screen.queryByText('没有符合条件的频道')).toBeNull();
  });
});
