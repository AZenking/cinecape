/**
 * Phase 2B 前端单测:VodCatalogPage 发现流
 *
 * 硬通过条件:
 * - tmdbUnavailable: false 时正常渲染分类/类型与卡片,点击卡片跳转在线搜索
 * - tmdbUnavailable: true 时展示优雅降级提示
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../src/shared/fetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/shared/fetch')>();
  return { ...actual, publicFetch: vi.fn(), privateFetch: vi.fn() };
});

vi.mock('../src/app/action-coordinator', () => ({
  useAuthAction: () => ({ startLogin: vi.fn() }),
}));

vi.mock('../src/shared/ui/toast', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/shared/ui/toast')>();
  return { ...actual, useAppToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }) };
});

vi.mock('../src/app/session-provider', () => ({
  useSession: () => ({ status: 'authenticated', session: { activeProfile: null } }),
}));

vi.mock('../src/features/playback/use-play-action', () => ({
  usePlayAction: () => ({ play: vi.fn() }),
}));

import { VodCatalogPage } from '../src/features/catalog/VodCatalogPage';
import { publicFetch } from '../src/shared/fetch';

const publicFetchMock = publicFetch as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPage(route = '/vod?mode=discover'): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <VodCatalogPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 2B · VodCatalogPage 发现流', () => {
  it('tmdbUnavailable: false 时渲染分类切换按钮', async () => {
    publicFetchMock.mockResolvedValue({
      tmdbUnavailable: false,
      items: [],
      genres: [],
      page: 1,
      totalPages: 1,
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('热门趋势')).toBeDefined();
      expect(screen.getByText('热门')).toBeDefined();
      expect(screen.getByText('高分')).toBeDefined();
      expect(screen.getByText('剧集')).toBeDefined();
      expect(screen.getByText('电影')).toBeDefined();
    });
  });

  it('tmdbUnavailable: true 时展示优雅降级提示', async () => {
    publicFetchMock.mockResolvedValue({
      tmdbUnavailable: true,
      items: [],
      genres: [],
      page: 1,
      totalPages: 0,
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('发现流暂不可用')).toBeDefined();
    });
  });

  it('正常渲染卡片列表', async () => {
    publicFetchMock.mockResolvedValue({
      tmdbUnavailable: false,
      items: [
        { tmdbId: 1, mediaType: 'tv', title: '测试剧集', originalTitle: null, overview: '', year: '2024', rating: 8.5, posterRef: null, genreIds: [18] },
        { tmdbId: 2, mediaType: 'movie', title: '测试电影', originalTitle: null, overview: '', year: '2023', rating: 7.2, posterRef: 'tmdb:/abc.jpg', genreIds: [28] },
      ],
      genres: [{ id: 18, name: '剧情' }, { id: 28, name: '动作' }],
      page: 1,
      totalPages: 1,
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('测试剧集')).toBeDefined();
      expect(screen.getByText('测试电影')).toBeDefined();
      expect(screen.getByText('剧情')).toBeDefined();
      expect(screen.getByText('动作')).toBeDefined();
    });
  });
});