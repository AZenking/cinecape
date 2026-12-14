/**
 * A5 契约钉:
 * - CreateSourceModal 单类型语境:allowedKinds 恰一项 → 隐藏冗余类型页签,
 *   标题直达语境(新建直播源/新建节目单来源/新建点播源);多类型保持「新建来源」+ 页签;
 *   单类型提交体 kind 不变(创建语义零回退);
 * - ChannelEditModal 空 EPG 源引导文案准确命名「节目单」标签(不再引用不存在的「EPG 来源」);
 * - settings-epg-page 结果总数只呈现一次:表底分页栏(显示第 X - Y 条 · 共 N 条),
 *   工具栏不再重复;单页/空态呈现合理(空态无计数栏)。
 *
 * rig 惯例:stub 全局 fetch,零真实网络;观察端挂应用单例 QueryClient。
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toast } from '@heroui/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { CreateSourceModal } from '../../src/features/settings/components/CreateSourceModal';
import { ChannelEditModal } from '../../src/features/settings/components/ChannelEditModal';
import { SettingsEpgPage } from '../../src/features/settings/settings-epg-page';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import type { CandidateDto } from '../../src/features/settings/shared/settings-api';

let fetchCalls: Array<{ method: string; path: string; body: Record<string, unknown> | null }> = [];
let channelsFixture: CandidateDto[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function installFetchMock(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), 'http://localhost:3000');
      const path = url.pathname;
      const method = (init?.method ?? 'GET').toUpperCase();
      let body: Record<string, unknown> | null = null;
      if (typeof init?.body === 'string' && init.body !== '') {
        body = JSON.parse(init.body) as Record<string, unknown>;
      }
      fetchCalls.push({ method, path, body });
      if (path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (path === '/api/settings/household') {
        return jsonResponse({ name: '家', language: 'zh-CN', timezone: 'Asia/Shanghai', version: 1, mainProfileVersion: 1 });
      }
      if (path === '/api/settings/source-roots') {
        return jsonResponse([]);
      }
      if (path === '/api/settings/sources' && method === 'GET') {
        return jsonResponse({ items: [], page: 1, pageSize: 20, total: 0 });
      }
      if (path === '/api/settings/sources' && method === 'POST') {
        return jsonResponse(
          {
            id: 'created-1',
            kind: body?.kind ?? 'iptv',
            name: body?.name ?? '',
            enabled: true,
            version: 1,
            epgSourceId: null,
            locationLabel: 'example.tv',
            lastSuccessAt: null,
            lastJobId: null,
          },
          201,
        );
      }
      if (path === '/api/settings/catalog/candidates/query' && method === 'POST') {
        return jsonResponse({
          items: channelsFixture,
          total: channelsFixture.length,
          counts: { all: channelsFixture.length, visible: channelsFixture.length, hidden: 0 },
          page: 1,
          pageSize: 50,
        });
      }
      return jsonResponse({});
    }),
  );
}

function renderWithProviders(node: ReactNode): void {
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/iptv']}>
      <QueryClientProvider client={appQueryClient}>
        <SettingsAccessProvider>{node}</SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  Toast.toast.clear();
  fetchCalls = [];
  channelsFixture = [];
  installFetchMock();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('A5 · CreateSourceModal 单类型语境', () => {
  vi.setConfig({ testTimeout: 15000 });

  it.each([
    ['iptv', '新建直播源', '播放列表地址(M3U URL)'],
    ['epg', '新建节目单来源', '节目单地址(XMLTV URL)'],
    ['vod', '新建点播源', '在线点播根地址(Apple CMS URL)'],
  ] as const)('allowedKinds=[%s]:标题「%s」,无类型页签,专属字段在位', async (kind, heading, fieldLabel) => {
    renderWithProviders(
      <CreateSourceModal allowedKinds={[kind]} onCreated={vi.fn()} onCancel={vi.fn()} />,
    );

    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByLabelText(fieldLabel)).toBeInTheDocument();
  });

  it('多类型保持「新建来源」+ 类型页签(子集恰呈现允许项)', async () => {
    renderWithProviders(
      <CreateSourceModal allowedKinds={['nas', 'vod']} onCreated={vi.fn()} onCancel={vi.fn()} />,
    );

    expect(await screen.findByRole('heading', { name: '新建来源' })).toBeVisible();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['NAS', '在线点播(VOD)']);
  });

  it('单类型创建语义零回退:提交体 kind 正确且免当次密码', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    renderWithProviders(
      <CreateSourceModal allowedKinds={['iptv']} onCreated={onCreated} onCancel={vi.fn()} />,
    );
    await screen.findByRole('heading', { name: '新建直播源' });

    await user.type(screen.getByLabelText('来源名称'), '我的直播源');
    await user.type(screen.getByLabelText('播放列表地址(M3U URL)'), 'http://example.tv/a.m3u');
    await user.click(screen.getByTestId('create-source-submit'));

    await waitFor(() => {
      const call = fetchCalls.find((c) => c.method === 'POST' && c.path === '/api/settings/sources');
      expect(call).toBeDefined();
      expect(call?.body).toMatchObject({ kind: 'iptv', name: '我的直播源', remoteUrl: 'http://example.tv/a.m3u' });
      expect(call?.body).not.toHaveProperty('ownerPassword');
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  });

  it('单类型无孤儿 tabpanel:表单可访问名随语境标题;allowedKinds 收敛越界 defaultKind', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    renderWithProviders(
      <CreateSourceModal allowedKinds={['epg']} defaultKind="iptv" onCreated={onCreated} onCancel={vi.fn()} />,
    );

    // 语境标题直达;表单可访问名 = 语境标题(不再是固定「新建来源」)
    expect(await screen.findByRole('heading', { name: '新建节目单来源' })).toBeVisible();
    expect(screen.getByRole('form', { name: '新建节目单来源' })).toBeInTheDocument();
    // 单类型直渲字段:无 tab / 孤儿 tabpanel(悬空 aria-labelledby 与多余 pt-4 一并消除)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
    // defaultKind=iptv 越界 → 收敛到 allowedKinds=['epg']:呈现 EPG 专属字段
    expect(screen.getByLabelText('节目单地址(XMLTV URL)')).toBeInTheDocument();
    expect(screen.queryByLabelText('播放列表地址(M3U URL)')).not.toBeInTheDocument();

    // 提交体 kind=epg(而非越界的 defaultKind=iptv),创建语义零回退
    await user.type(screen.getByLabelText('来源名称'), '我的节目单');
    await user.type(screen.getByLabelText('节目单地址(XMLTV URL)'), 'https://example.tv/epg.xml');
    await user.click(screen.getByTestId('create-source-submit'));
    await waitFor(() => {
      const call = fetchCalls.find((c) => c.method === 'POST' && c.path === '/api/settings/sources');
      expect(call).toBeDefined();
      expect(call?.body).toMatchObject({ kind: 'epg', name: '我的节目单', remoteUrl: 'https://example.tv/epg.xml' });
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  });
});

describe('A5 · ChannelEditModal 空节目单源引导文案', () => {
  it('准确命名「节目单」标签,不再引用不存在的「EPG 来源」', async () => {
    const user = userEvent.setup();
    const channel: CandidateDto = {
      id: 'ch-1',
      type: 'channel',
      title: 'CCTV-1 综合',
      description: null,
      contentLevel: null,
      poster: null,
      version: 1,
      available: true,
      visible: true,
      logoUrl: null,
      lineCount: 1,
    };
    renderWithProviders(
      <ChannelEditModal isOpen channel={channel} epgSources={[]} onSaved={vi.fn()} onClose={vi.fn()} />,
    );

    await user.click(await screen.findByRole('tab', { name: /EPG 节目单匹配/ }));
    const guidance = await screen.findByText(/暂无可用节目单数据源/);
    expect(guidance).toHaveTextContent('请先在「节目单」标签添加并同步 XMLTV 数据源');
    expect(screen.queryByText(/「EPG 来源」/)).not.toBeInTheDocument();
  });
});

describe('A5 · 频道管理结果总数只呈现一次', () => {
  vi.setConfig({ testTimeout: 15000 });

  function makeChannel(seq: number): CandidateDto {
    return {
      id: `ch-${seq}`,
      type: 'channel',
      title: `频道-${seq}`,
      description: null,
      contentLevel: null,
      poster: null,
      version: 1,
      available: true,
      visible: true,
      logoUrl: null,
      lineCount: 1,
    };
  }

  it('单页:表底呈现区间与总数,工具栏无重复计数、无分页控件', async () => {
    channelsFixture = [makeChannel(1), makeChannel(2), makeChannel(3)];
    renderWithProviders(<SettingsEpgPage hideHeader />);

    await screen.findByTestId('channel-row-ch-1');
    expect(screen.queryByTestId('channel-result-count')).not.toBeInTheDocument();
    expect(screen.getByTestId('channel-range')).toHaveTextContent('显示第 1 - 3 条 · 共 3 条');
    expect(screen.queryByRole('button', { name: '下一页' })).not.toBeInTheDocument();
  });

  it('空态:呈现空态提示,不呈现计数栏', async () => {
    channelsFixture = [];
    renderWithProviders(<SettingsEpgPage hideHeader />);

    expect(await screen.findByTestId('epg-channel-empty')).toBeVisible();
    expect(screen.queryByTestId('channel-result-count')).not.toBeInTheDocument();
    expect(screen.queryByTestId('channel-range')).not.toBeInTheDocument();
  });
});