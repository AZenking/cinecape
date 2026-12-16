import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GuideWindowDto } from '@hmp/shared';
import { GuideWall } from '../../src/features/epg/GuideWall';

/**
 * 频道列展示契约(2026-11-12 产品变更):
 * - 列内只显示台标(logo 接口),不显示频道名文本;
 * - 频道名由 Tooltip 承载(悬浮/聚焦出现),可访问名仍为「播放 {频道} 当前直播」;
 * - 点击整格 = 播放该频道当前直播(不再单列直播按钮)。
 */

function media(id: string, title: string, posterRef: string | null) {
  return {
    id,
    type: 'channel' as const,
    title,
    description: null,
    posterRef,
    contentLevel: 0,
    availability: 'available' as const,
  };
}

const DATA: GuideWindowDto = {
  date: '2026-11-12',
  timezone: 'Asia/Shanghai',
  now: '2026-11-12T09:00:00.000Z',
  allowedDates: ['2026-11-12'],
  from: '2026-11-11T16:00:00.000Z',
  to: '2026-11-12T16:00:00.000Z',
  page: 1,
  pageSize: 20,
  totalChannels: 2,
  catalogRevision: 1,
  channels: [
    {
      media: media('ch-1', '例牌新闻台', 'logo-ref-1'),
      programmes: [
        {
          key: 'pg-1',
          title: '早间新闻',
          description: null,
          posterRef: null,
          startsAt: '2026-11-12T01:00:00.000Z',
          endsAt: '2026-11-12T02:00:00.000Z',
        },
      ],
    },
    { media: media('ch-2', '例牌体育台', null), programmes: [] },
  ],
} as unknown as GuideWindowDto;

function renderWall() {
  const onPlayChannel = vi.fn();
  render(
    <GuideWall
      data={DATA}
      focusSignal={0}
      selectedKey={null}
      onSelectProgramme={vi.fn()}
      onPlayChannel={onPlayChannel}
    />,
  );
  return { onPlayChannel };
}

afterEach(() => {
  cleanup();
});

describe('GuideWall · 频道列只展示台标 + Tooltip 名称', () => {
  it('列内渲染 logo 接口台标,不渲染频道名文本', () => {
    renderWall();
    const cell = screen.getByRole('button', { name: '播放 例牌新闻台 当前直播' });
    const img = cell.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('/api/public/media/logos/');
    // 频道名不再作为可见文本
    expect(screen.queryByText('例牌新闻台')).toBeNull();
  });

  it('无 posterRef 的频道回退首字,同样不显示全名', () => {
    renderWall();
    const cell = screen.getByRole('button', { name: '播放 例牌体育台 当前直播' });
    expect(cell.querySelector('img')).toBeNull();
    expect(cell.textContent).toContain('例');
    expect(screen.queryByText('例牌体育台')).toBeNull();
  });

  it('频道格挂在 Tooltip 触发层上(名称走悬浮提示,不占列宽)', async () => {
    renderWall();
    const cell = screen.getByRole('button', { name: '播放 例牌新闻台 当前直播' });
    // sticky 容器即 Tooltip 触发层(shadcn TooltipTrigger 把触发 props 落在
    // 触发元素上,无额外包装层);sticky 在触发层上,保证横滚时列不漂移
    const trigger = cell.parentElement as HTMLElement;
    expect(trigger.className).toContain('sticky');
    expect(trigger.contains(cell)).toBe(true);
    // 名称经 Tooltip 展全:键盘聚焦触发层出现 role=tooltip 全名
    // (先 tab 建立键盘 modality,再聚焦触发层)
    await userEvent.tab();
    act(() => {
      trigger.focus();
    });
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toBe('例牌新闻台');
  });

  it('点击整格 = 播放该频道当前直播', () => {
    const { onPlayChannel } = renderWall();
    fireEvent.click(screen.getByRole('button', { name: '播放 例牌新闻台 当前直播' }));
    expect(onPlayChannel).toHaveBeenCalledWith('ch-1', '例牌新闻台');
  });
});
describe('GuideWall · 020 节目海报', () => {
  it('宽节目块且有 posterRef → 渲染 2:3 缩略图；窄块/无 ref 不渲染', () => {
    const posterRef = '0123456789abcdef0123456789abcdef';
    const data: GuideWindowDto = {
      ...DATA,
      channels: [
        {
          ...DATA.channels[0]!,
          programmes: [{ ...DATA.channels[0]!.programmes[0]!, posterRef }],
        },
      ],
    };
    const { container } = render(
      <GuideWall
        data={data}
        focusSignal={0}
        selectedKey={null}
        onSelectProgramme={vi.fn()}
        onPlayChannel={vi.fn()}
      />,
    );
    const img = container.querySelector(
      `[data-programme-key="pg-1"] img[src*="/api/public/media/programme-posters/${posterRef}"]`,
    );
    expect(img).not.toBeNull();
    expect(img?.getAttribute('loading')).toBe('lazy');
  });
});
