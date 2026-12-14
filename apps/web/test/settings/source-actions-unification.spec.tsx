/**
 * A 级体验统一(直播源 × 节目单)契约钉:
 *
 * A1 操作列同一肌肉记忆:立即同步 → 启停开关(+已启用/已停用)→ 更多操作菜单;
 *    原始数据/删除收拢进 HeroUI Dropdown,不再夹排;弹层挂载在菜单之外,
 *    菜单收起不卸载已打开的对话框;
 * A2 同步词汇统一(上次同步/尚无成功同步/同步完成);计数明细按来源类型呈现 ——
 *    iptv 不渲染恒 0 的「频道/节目」,epg 才渲染;
 * A3 节目单独立「优先级」列:启用源 #1/#2 顺位(服务端级联仅启用源参与),
 *    停用源「—」;上移/下移在优先级列内,与原始数据/删除分离;一行匹配规则说明;
 * A4 窄屏横向滚动提示(md:hidden,与频道管理同一视觉约定)。
 *
 * rig 惯例:stub 全局 fetch 走真实 privateFetch 底座,观察端挂应用单例 QueryClient;
 * DTO 手写最小合法对象,零真实网络。
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toast } from '@heroui/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { SettingsSourcesPage } from '../../src/features/settings/settings-sources-page';
import { SettingsEpgPriorities } from '../../src/features/settings/settings-epg-priorities';
import { SettingsAccessProvider } from '../../src/features/settings/settings-access-provider';
import { queryClient as appQueryClient } from '../../src/shared/query/client';
import type { RefreshDto, SourceDto } from '../../src/features/settings/shared/settings-api';
import type { EpgSourcePriorityDto } from '@hmp/shared';

let fetchCalls: Array<{ method: string; path: string }> = [];
let sourcesFixture: SourceDto[] = [];
let jobsFixture: Record<string, RefreshDto> = {};
let prioritiesFixture: EpgSourcePriorityDto[] = [];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function makeSource(overrides: Partial<SourceDto> & Pick<SourceDto, 'id' | 'name' | 'enabled'>): SourceDto {
  return {
    kind: 'iptv',
    version: 1,
    epgSourceId: null,
    locationLabel: 'media.example.tv',
    lastSuccessAt: '2026-11-09T08:00:00Z',
    lastJobId: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<RefreshDto> & Pick<RefreshDto, 'id' | 'sourceId' | 'status'>): RefreshDto {
  return {
    version: 1,
    createdAt: '2026-11-09T07:00:00Z',
    startedAt: null,
    finishedAt: null,
    expiresAt: null,
    counts: { added: 1, updated: 156, missing: 0, failed: 0, channels: 0, programmes: 0 },
    confirmationReason: null,
    errorCode: null,
    ...overrides,
  };
}

function installFetchMock(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), 'http://localhost:3000');
      const path = url.pathname;
      const method = (init?.method ?? 'GET').toUpperCase();
      fetchCalls.push({ method, path });
      if (path === '/api/settings/access') {
        return jsonResponse({ unlocked: true, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
      }
      if (path === '/api/settings/household') {
        return jsonResponse({ name: '家', language: 'zh-CN', timezone: 'Asia/Shanghai', version: 1, mainProfileVersion: 1 });
      }
      if (path === '/api/settings/sources' && method === 'GET') {
        return jsonResponse({ items: sourcesFixture, page: 1, pageSize: 20, total: sourcesFixture.length });
      }
      if (path === '/api/settings/sources/epg-priorities' && method === 'GET') {
        return jsonResponse({ sources: [...prioritiesFixture].sort((a, b) => a.priority - b.priority) });
      }
      const refreshMatch = /^\/api\/settings\/refreshes\/([^/]+)$/.exec(path);
      if (refreshMatch !== null && method === 'GET') {
        const job = jobsFixture[refreshMatch[1] ?? ''];
        if (job !== undefined) {
          return jsonResponse(job);
        }
      }
      if (/^\/api\/settings\/sources\/[^/]+\/snapshots$/.test(path) && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (/^\/api\/settings\/sources\/[^/]+\/archive$/.test(path) && method === 'POST') {
        return jsonResponse({});
      }
      return jsonResponse({});
    }),
  );
}

function renderBoard(node: ReactNode): void {
  appQueryClient.clear();
  render(
    <MemoryRouter initialEntries={['/settings/iptv']}>
      <QueryClientProvider client={appQueryClient}>
        <SettingsAccessProvider>{node}</SettingsAccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** 行内操作控件的文档序(A1 肌肉记忆钉) */
function actionOrder(row: HTMLElement, testIds: string[]): string[] {
  const selector = testIds.map((id) => `[data-testid="${id}"]`).join(',');
  return Array.from(row.querySelectorAll(selector)).map(
    (el) => el.getAttribute('data-testid') ?? '',
  );
}

beforeEach(() => {
  Toast.toast.clear();
  fetchCalls = [];
  sourcesFixture = [];
  jobsFixture = {};
  prioritiesFixture = [];
  installFetchMock();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('A1/A2 · 直播源操作列统一与同步词汇/计数', () => {
  vi.setConfig({ testTimeout: 15000 });

  it('操作列顺序 = 立即同步 → 启停开关 → 更多操作;删除/原始数据不在行内夹排', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true, lastJobId: 'job-ok' })];
    jobsFixture = { 'job-ok': makeJob({ id: 'job-ok', sourceId: 's-1', status: 'succeeded' }) };
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);

    const row = await screen.findByTestId('source-row-s-1');
    await waitFor(() => expect(screen.getByTestId('source-more-s-1')).toBeInTheDocument());

    // 顺序钉:主同步 → 开关 → 更多操作(与节目单看板同一相对槽位)
    expect(actionOrder(row, ['source-import-s-1', 'source-toggle-s-1', 'source-more-s-1'])).toEqual([
      'source-import-s-1',
      'source-toggle-s-1',
      'source-more-s-1',
    ]);
    expect(screen.getByTestId('source-import-s-1')).toHaveTextContent('立即同步');
    expect(screen.getByTestId('source-toggle-s-1')).toHaveTextContent('已启用');

    // 破坏性/次要入口未打开菜单时不在行内(不夹在同步与开关之间)
    expect(within(row).queryByTestId('source-delete-s-1')).not.toBeInTheDocument();
    expect(within(row).queryByTestId('source-raw-open-s-1')).not.toBeInTheDocument();

    // 菜单内恰两项:原始数据 + 删除(danger)
    const user = userEvent.setup();
    await user.click(screen.getByTestId('source-more-s-1'));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByTestId('source-raw-open-s-1')).toBeInTheDocument();
    expect(within(menu).getByTestId('source-delete-s-1')).toBeInTheDocument();
  });

  it('更多操作打开原始数据:菜单收起后对话框仍在(弹层挂载在 Dropdown 之外)', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true })];
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-s-1');

    await user.click(screen.getByTestId('source-more-s-1'));
    await user.click(await screen.findByTestId('source-raw-open-s-1'));

    // 菜单已收起,查看器仍然打开(若弹层挂在 Popover 内会随菜单卸载)
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(await screen.findByText('原始导入数据 · 直播源A')).toBeVisible();
  });

  it('更多操作打开归档确认:确认后 POST archive 携带 expectedVersion', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true, version: 7 })];
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-s-1');

    await user.click(screen.getByTestId('source-more-s-1'));
    await user.click(await screen.findByTestId('source-delete-s-1'));
    expect(await screen.findByText('删除「直播源A」？')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '归档来源' }));

    await waitFor(() => {
      expect(fetchCalls.some((c) => c.method === 'POST' && c.path === '/api/settings/sources/s-1/archive')).toBe(true);
    });
  });

  it('关闭原始数据弹层后焦点回到更多操作触发按钮(键盘用户不掉到 body)', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true })];
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-s-1');
    const trigger = screen.getByTestId('source-more-s-1');

    await user.click(trigger);
    await user.click(await screen.findByTestId('source-raw-open-s-1'));
    expect(await screen.findByText('原始导入数据 · 直播源A')).toBeVisible();

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('关闭归档确认弹层后焦点回到更多操作触发按钮(键盘用户不掉到 body)', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true })];
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-s-1');
    const trigger = screen.getByTestId('source-more-s-1');

    await user.click(trigger);
    await user.click(await screen.findByTestId('source-delete-s-1'));
    expect(await screen.findByText('删除「直播源A」？')).toBeVisible();

    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('iptv 计数明细只呈现 新增/更新/缺失/失败,不渲染恒 0 的 频道/节目;词汇统一「同步」', async () => {
    sourcesFixture = [
      makeSource({ id: 's-1', name: '直播源A', enabled: true, lastJobId: 'job-ok' }),
      makeSource({ id: 's-2', name: '直播源B', enabled: true, lastSuccessAt: null }),
    ];
    jobsFixture = { 'job-ok': makeJob({ id: 'job-ok', sourceId: 's-1', status: 'succeeded' }) };
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-s-1');

    // 词汇统一:上次同步 / 尚无成功同步(不再出现「导入」)
    expect(screen.getByTestId('source-row-s-1')).toHaveTextContent('上次同步');
    expect(screen.getByTestId('source-row-s-2')).toHaveTextContent('尚无成功同步');
    expect(screen.getByTestId('source-row-s-1')).not.toHaveTextContent('导入');

    // 展开计数明细
    await user.click(screen.getByText('上次同步完成,查看计数明细'));
    const counts = await screen.findByTestId('source-job-counts-s-1');
    expect(counts).toHaveTextContent('新增');
    expect(counts).toHaveTextContent('更新');
    expect(counts).toHaveTextContent('156');
    expect(counts).toHaveTextContent('缺失');
    expect(counts).toHaveTextContent('失败');
    expect(within(counts).queryByText('频道')).not.toBeInTheDocument();
    expect(within(counts).queryByText('节目')).not.toBeInTheDocument();
  });

  it('epg 源计数明细保留 频道/节目(字段对该类型真实适用)', async () => {
    sourcesFixture = [makeSource({ id: 'e-1', name: '节目单A', kind: 'epg', enabled: true, lastJobId: 'job-epg' })];
    jobsFixture = {
      'job-epg': makeJob({
        id: 'job-epg',
        sourceId: 'e-1',
        status: 'succeeded',
        counts: { added: 2, updated: 3, missing: 0, failed: 0, channels: 6, programmes: 900 },
      }),
    };
    const user = userEvent.setup();
    renderBoard(<SettingsSourcesPage kinds={['epg']} hideHeader hideViewContent />);
    await screen.findByTestId('source-row-e-1');

    await user.click(screen.getByText('上次同步完成,查看计数明细'));
    const counts = await screen.findByTestId('source-job-counts-e-1');
    expect(counts).toHaveTextContent('频道');
    expect(counts).toHaveTextContent('6');
    expect(counts).toHaveTextContent('节目');
    expect(counts).toHaveTextContent('900');
  });

  it('窄屏横向滚动提示存在且仅窄屏可见(md:hidden,与频道管理同一约定)', async () => {
    sourcesFixture = [makeSource({ id: 's-1', name: '直播源A', enabled: true })];
    renderBoard(<SettingsSourcesPage kinds={['iptv']} hideHeader hideViewContent />);
    const hint = await screen.findByText('左右滑动查看同步状态与更多操作');
    expect(hint.className).toContain('md:hidden');
  });
});

describe('A1/A3 · 节目单优先级列与操作列统一', () => {
  vi.setConfig({ testTimeout: 15000 });

  beforeEach(() => {
    sourcesFixture = [
      makeSource({ id: 'epg-a', name: '官方 XMLTV', kind: 'epg', enabled: true }),
      makeSource({ id: 'epg-c', name: '第三方聚合源', kind: 'epg', enabled: true }),
      makeSource({ id: 'epg-b', name: '社区备用 EPG', kind: 'epg', enabled: false, lastSuccessAt: null }),
    ];
    prioritiesFixture = [
      { sourceId: 'epg-a', name: '官方 XMLTV', priority: 10, channelCount: 180, lastSyncAt: '2026-11-09T08:00:00Z' },
      { sourceId: 'epg-c', name: '第三方聚合源', priority: 30, channelCount: 12, lastSyncAt: '2026-11-01T23:30:00Z' },
    ];
  });

  it('优先级列:启用源 #1/#2 顺位,停用源「—」;上移/下移在优先级列内,与删除分离', async () => {
    renderBoard(<SettingsEpgPriorities />);
    await screen.findByTestId('epg-priority-row-epg-a');

    expect(screen.getByTestId('epg-priority-rank-epg-a')).toHaveTextContent('#1');
    expect(screen.getByTestId('epg-priority-rank-epg-c')).toHaveTextContent('#2');
    expect(screen.getByTestId('epg-priority-rank-epg-b')).toHaveTextContent('—');

    // 排序按钮与名次同列(同一单元格),不在操作列
    const rankCell = screen.getByTestId('epg-priority-rank-epg-a').closest('td');
    expect(rankCell).not.toBeNull();
    expect(within(rankCell as HTMLElement).getByTestId('epg-priority-up-epg-a')).toBeInTheDocument();
    expect(within(rankCell as HTMLElement).getByTestId('epg-priority-down-epg-a')).toBeInTheDocument();

    // 操作列顺序 = 立即同步 → 启停开关 → 更多操作;无排序箭头、无夹排删除
    const row = screen.getByTestId('epg-priority-row-epg-a');
    expect(actionOrder(row, ['epg-source-sync-epg-a', 'epg-source-toggle-epg-a', 'source-more-epg-a'])).toEqual([
      'epg-source-sync-epg-a',
      'epg-source-toggle-epg-a',
      'source-more-epg-a',
    ]);
    const actionCell = screen.getByTestId('source-more-epg-a').closest('td');
    expect(within(actionCell as HTMLElement).queryByTestId('epg-priority-up-epg-a')).not.toBeInTheDocument();
    expect(within(actionCell as HTMLElement).queryByTestId('source-delete-epg-a')).not.toBeInTheDocument();

    // 边界禁用保留:首行禁上移、末行禁下移
    expect(screen.getByTestId('epg-priority-up-epg-a')).toBeDisabled();
    expect(screen.getByTestId('epg-priority-down-epg-b')).toBeDisabled();
  });

  it('一行匹配规则说明:升序匹配、停用不参与、保存才生效;窄屏滚动提示在位', async () => {
    renderBoard(<SettingsEpgPriorities />);
    const hint = await screen.findByTestId('epg-priorities-hint');
    expect(hint).toHaveTextContent('#1 最先命中');
    expect(hint).toHaveTextContent('已停用来源不参与匹配');
    expect(hint).toHaveTextContent('保存排序');
    const scrollHint = screen.getByText('左右滑动查看优先级、同步状态与更多操作');
    expect(scrollHint.className).toContain('md:hidden');
  });

  it('草稿重排后顺位随显示序更新;保存/取消条行为保留', async () => {
    const user = userEvent.setup();
    renderBoard(<SettingsEpgPriorities />);
    await screen.findByTestId('epg-priority-row-epg-a');

    // 官方 XMLTV 下移 → c,a,b;顺位按新显示序(仅启用源计数)
    await user.click(screen.getByTestId('epg-priority-down-epg-a'));
    expect(screen.getByTestId('epg-priority-rank-epg-c')).toHaveTextContent('#1');
    expect(screen.getByTestId('epg-priority-rank-epg-a')).toHaveTextContent('#2');
    expect(screen.getByTestId('epg-priority-rank-epg-b')).toHaveTextContent('—');
    expect(screen.getByTestId('epg-priorities-dirty')).toHaveTextContent('未保存');

    // 取消丢弃草稿:顺位回服务端现序
    await user.click(screen.getByTestId('epg-priorities-cancel'));
    expect(screen.getByTestId('epg-priority-rank-epg-a')).toHaveTextContent('#1');
    expect(screen.getByTestId('epg-priority-rank-epg-c')).toHaveTextContent('#2');
  });

  it('同步状态呈现与直播源同构:成功 = 绿点 + 同步完成;更多操作菜单共用同一入口', async () => {
    sourcesFixture = sourcesFixture.map((source) =>
      source.id === 'epg-a' ? { ...source, lastJobId: 'job-done' } : source,
    );
    jobsFixture = { 'job-done': makeJob({ id: 'job-done', sourceId: 'epg-a', status: 'succeeded' }) };
    const user = userEvent.setup();
    renderBoard(<SettingsEpgPriorities />);
    await screen.findByTestId('epg-priority-row-epg-a');

    const row = screen.getByTestId('epg-priority-row-epg-a');
    await waitFor(() => expect(row).toHaveTextContent('同步完成'));
    // 绿点与直播源看板同一语义色呈现
    const statusDot = row.querySelector('.bg-success');
    expect(statusDot).not.toBeNull();

    // 更多操作菜单:原始数据 + 删除,弹层在菜单外
    await user.click(screen.getByTestId('source-more-epg-a'));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByTestId('source-raw-open-epg-a')).toBeInTheDocument();
    expect(within(menu).getByTestId('source-delete-epg-a')).toBeInTheDocument();
  });
});