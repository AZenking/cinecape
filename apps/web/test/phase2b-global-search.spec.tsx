import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GlobalSearchBar } from '../src/shared/ui/global-search-bar';

function LocationProbe() {
  return <output data-testid="search-location">{useLocation().pathname}</output>;
}

function renderSearchBar(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GlobalSearchBar />
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route path="/media/:id" element={<LocationProbe />} />
          <Route path="/vod/titles/:titleRef" element={<LocationProbe />} />
          <Route path="/live/watch/:channelId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function media(id: string, title: string, type = 'movie') {
  return { id, title, type, posterRef: null, description: null, contentLevel: null, availability: 'available' };
}

function stubSearchRequests(vodStatus = 200) {
  const requests = vi.fn(async (input: string) => {
    const { pathname } = new URL(input, 'http://localhost');
    switch (pathname) {
      case '/api/public/media':
        return Response.json({
          items: Array.from({ length: 6 }, (_, i) => media(`m${i + 1}`, `测试影片${i + 1}`)),
          page: 1, pageSize: 5, total: 6,
        });
      case '/api/public/vod/search':
        return vodStatus === 200
          ? Response.json({
              searchId: 'search-1',
              items: [{ titleRef: 'title-1', title: '测试在线影片', year: '2026', sourceLabel: '测试来源', posterRef: null }],
              sources: [], nextCursor: null, partial: false, reasons: [], expiresAt: '2026-12-08T12:00:00Z',
            })
          : Response.json({ status: vodStatus, title: '搜索服务不可用' }, { status: vodStatus });
      case '/api/public/live/channels':
        return Response.json({
          items: [{
            media: media('ch-1', '测试频道', 'channel'),
            groupKey: 'news', groupLabel: '新闻频道', current: null, next: null,
          }],
          page: 1, pageSize: 5, total: 1, now: '2026-12-07T12:00:00Z',
          timezone: 'Asia/Shanghai', catalogRevision: 1,
        });
      default:
        return Response.json({ status: 404, title: '未配置的测试路由' }, { status: 404 });
    }
  });
  vi.stubGlobal('fetch', requests);
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

describe('Phase 2B · GlobalSearchBar', () => {
  it('使用三路真实接口参数，从各自的响应结构渲染结果', async () => {
    const requests = stubSearchRequests();
    renderSearchBar();
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: '全局搜索' }), '测试');

    expect(await screen.findByRole('button', { name: '测试影片5 movie' })).toBeInTheDocument();
    expect(screen.queryByText('测试影片6')).toBeNull();
    expect(await screen.findByRole('button', { name: '测试在线影片 2026' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '测试频道 新闻频道' })).toBeInTheDocument();
    const requestedQueries = Object.fromEntries(requests.mock.calls.map(([input]) => {
      const url = new URL(input, 'http://localhost');
      return [url.pathname, Object.fromEntries(url.searchParams)];
    }));
    expect(requestedQueries).toEqual({
      '/api/public/media': { q: '测试', pageSize: '5' },
      '/api/public/vod/search': { q: '测试' },
      '/api/public/live/channels': { section: 'all', q: '测试', pageSize: '5' },
    });

    await user.click(screen.getByRole('button', { name: '测试在线影片 2026' }));
    expect(screen.getByTestId('search-location')).toHaveTextContent('/vod/titles/title-1');
  });

  it.each([400, 503])('在线 VOD 返回 %i 时仍显示本地和直播结果，可进入频道播放详情', async (status) => {
    stubSearchRequests(status);
    renderSearchBar();
    const user = userEvent.setup();
    const input = screen.getByRole('searchbox', { name: '全局搜索' });
    await user.type(input, '测试');

    expect(await screen.findByText('部分结果可用')).toBeInTheDocument();
    expect(screen.getByText('本地媒体库')).toBeInTheDocument();
    expect(screen.getByText('测试影片1')).toBeInTheDocument();
    const channel = screen.getByRole('button', { name: '测试频道 新闻频道' });
    await user.click(channel);
    expect(screen.getByTestId('search-location')).toHaveTextContent('/live/watch/ch-1');
    expect(input).toHaveValue('');
  });
});
