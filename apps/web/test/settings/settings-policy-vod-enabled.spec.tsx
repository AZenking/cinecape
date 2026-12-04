import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { UnsavedGuardProvider } from '../../src/features/settings/shared/unsaved-guard';
import { SettingsPolicyPage } from '../../src/features/settings/settings-policy-page';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import { AppToastRegion } from '../../src/shared/ui';
import type { PolicyDto, ProfileSummary } from '../../src/features/settings/shared/settings-api';

/**
 * VOD_ENABLED 开启时的内容策略页:
 * - 电视剧/电影分组海报卡,各自类型添加(同用 allowedMediaIds);
 * - 其他类型与无法解析的允许条目仍单独可管理;
 * - 禁止名单可添加/移除;
 * - 确认后去重合并进草稿,保存时整体替换。
 */
vi.mock('../../src/shared/feature-flags', async (importOriginal) => {
  // 其余 flag 保持真值,只把 VOD_ENABLED 打开(本文件专测开启态)
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, VOD_ENABLED: true };
});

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
  version: 2,
};

const POLICY: PolicyDto = {
  profileId: MAIN.id,
  maxContentLevel: 6,
  allowUnrated: false,
  allowedMediaIds: ['series-1', 'legacy-vod'],
  blockedMediaIds: ['movie-1'],
  allowedChannelIds: [],
  version: 7,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const CATALOG = [
  { id: 'series-1', type: 'series', title: '纪录片系列', logoUrl: null },
  { id: 'series-2', type: 'series', title: '动画系列', logoUrl: null },
  { id: 'movie-1', type: 'movie', title: '动画电影', logoUrl: null },
  { id: 'movie-2', type: 'movie', title: '科幻电影', logoUrl: null },
  { id: 'ch-1', type: 'channel', title: 'CCTV-1 综合', logoUrl: null },
];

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
        body = JSON.parse(init.body);
      }
      fetchCalls.push({ method, path, body });
      if (path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (path === '/api/settings/profiles' && method === 'GET') {
        return jsonResponse([MAIN]);
      }
      if (path === `/api/settings/profiles/${MAIN.id}/policy` && method === 'GET') {
        return jsonResponse(POLICY);
      }
      if (path === `/api/settings/profiles/${MAIN.id}/policy/lists` && method === 'PUT') {
        return jsonResponse({ ...POLICY, ...(body as object), version: 8 });
      }
      if (path === '/api/settings/catalog/candidates/query' && method === 'POST') {
        const query = body as { ids?: string[]; type?: string; q?: string };
        const matched = CATALOG.filter((item) => {
          if (query.ids !== undefined && !query.ids.includes(item.id)) {
            return false;
          }
          if (query.type !== undefined && item.type !== query.type) {
            return false;
          }
          if (query.q !== undefined && !item.title.includes(query.q)) {
            return false;
          }
          return true;
        });
        return jsonResponse({
          items: matched.map((item) => ({
            description: null,
            contentLevel: null,
            poster: null,
            version: 1,
            available: true,
            visible: true,
            ...item,
          })),
          total: matched.length,
          counts: { all: matched.length, visible: matched.length, hidden: 0 },
          page: 1,
          pageSize: 100,
        });
      }
      return jsonResponse({});
    }),
  );
}

function renderPage(): void {
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/policy']}>
      <QueryClientProvider client={appQueryClient}>
        <AppToastRegion />
        <SettingsAccessProvider>
          <UnsavedGuardProvider>
            <Routes>
              <Route path="/settings/policy" element={<SettingsPolicyPage />} />
            </Routes>
          </UnsavedGuardProvider>
        </SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('内容策略页 VOD_ENABLED 开启', () => {
  beforeEach(() => {
    installFetchMock();
  });

  it('电视剧分组按类型展示海报卡,其他类型与未解析条目仍在「其他允许条目」', async () => {
    renderPage();
    const series = await screen.findByTestId('policy-media-group-series');
    expect(series).toHaveTextContent('纪录片系列');
    // 电影组此刻为空(电影只在禁止名单里):显示空提示,不串入电视剧条目
    expect(screen.queryByTestId('policy-media-group-movie')).toBeNull();
    // 每个分组各自类型添加入口
    expect(screen.getByTestId('policy-add-series')).toBeVisible();
    expect(screen.getByTestId('policy-add-movie')).toBeVisible();
    // 未解析的允许条目仍在其他允许条目里可移除
    await waitFor(() => expect(screen.getByText('legacy-vod')).toBeVisible());
    expect(screen.getByRole('button', { name: '移除 legacy-vod' })).toBeVisible();
  });

  it('按电影类型添加:选择器只列电影,确认后并入 allowedMediaIds 且去重', async () => {
    const user = userEvent.setup();
    renderPage();
    // 电影组初始为空(允许名单无电影),先等到编辑主体就绪再按类型添加
    await screen.findByTestId('policy-editor');

    await user.click(screen.getByTestId('policy-add-movie'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    // 类型限定:只出现电影
    await waitFor(() => expect(within(modal).getByTestId('catalog-picker-item-movie-2')).toBeVisible());
    expect(within(modal).queryByTestId('catalog-picker-item-series-2')).toBeNull();
    // 已在名单的电影也列出(选择器不隐藏),但确认时由调用方去重
    await user.click(within(modal).getByTestId('catalog-picker-item-movie-1'));
    await user.click(within(modal).getByTestId('catalog-picker-item-movie-2'));
    await user.click(within(modal).getByTestId('catalog-picker-confirm'));

    await waitFor(() => expect(screen.getByTestId('policy-media-group-movie')).toHaveTextContent('科幻电影'));
    expect(screen.getByTestId('policy-media-group-movie').querySelectorAll('li')).toHaveLength(2);

    await user.click(screen.getByTestId('policy-save-lists'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy/lists` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      // 既有顺序保留,新增按服务端顺序追加,movie-1 不重复
      expect(put!.body).toMatchObject({
        allowedMediaIds: ['series-1', 'legacy-vod', 'movie-1', 'movie-2'],
        blockedMediaIds: ['movie-1'],
      });
    });
  });

  it('禁止名单可管理:任意类型添加,移除后保存整体替换', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('policy-editor');

    await user.click(screen.getByTestId('policy-add-blocked'));
    const modal = await screen.findByTestId('catalog-picker-modal');
    await waitFor(() => expect(within(modal).getByTestId('catalog-picker-item-ch-1')).toBeVisible());
    await user.click(within(modal).getByTestId('catalog-picker-item-ch-1'));
    await user.click(within(modal).getByTestId('catalog-picker-confirm'));
    await waitFor(() => expect(screen.getByText('CCTV-1 综合')).toBeVisible());

    // 移除原有禁止项(动画电影)
    await user.click(screen.getByRole('button', { name: '移除 动画电影' }));
    await user.click(screen.getByTestId('policy-save-lists'));
    await waitFor(() => {
      const put = fetchCalls.find(
        (call) => call.path === `/api/settings/profiles/${MAIN.id}/policy/lists` && call.method === 'PUT',
      );
      expect(put).toBeDefined();
      expect(put!.body).toMatchObject({ blockedMediaIds: ['ch-1'] });
    });
  });
});