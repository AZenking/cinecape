/**
 * A4 · 全站顶栏窄视口结构钉(390px 直播/搜索重叠修复)。
 *
 * jsdom 无布局引擎,本套件钉住响应式结构契约(真实边界盒验证归 Playwright
 * responsive-matrix):
 * - <sm:弹性横排(flex)—— 两侧按内容定宽、导航弹性填充,取代等宽 1fr 侧栏
 *   网格(窄屏下侧栏挤占中区导致导航与搜索边界盒重叠的根因);
 * - ≥sm:三段网格 [1fr auto 1fr] 原样保留(桌面 1024–1680 布局不变);
 * - 导航链接窄屏内边距收拢(px-2 → sm:px-4),搜索按钮窄屏收一档
 *   (size-8 → sm:size-9),<360px 搜索让位隐藏;
 * - 身份菜单姓名窄屏隐藏(头像保留,可读名经 aria-label),桌面照常。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { PublicLayout } from '../src/layouts/PublicLayout';
import { AppProviders } from '../src/app/providers';
import { PUBLIC_NAV_ITEMS } from '../src/shared/ui/global-nav';

function stubGuestSession(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ type: 'about:blank', title: 'SESSION_INVALID' }), {
        status: 401,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    ),
  );
}

/** className 按空白切词精确匹配(避免 px-2 误匹配 px-2.5 一类子串) */
function hasClass(el: Element, cls: string): boolean {
  return el.className.split(/\s+/).includes(cls);
}

function renderLayout(): void {
  stubGuestSession();
  render(
    <MemoryRouter initialEntries={['/']}>
      <AppProviders>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="*" element={<h1>页面内容</h1>} />
          </Route>
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('A4 · AppHeader 窄视口结构(360–640 零重叠契约)', () => {
  it('导航条:<sm 弹性横排,≥sm 保留三段网格(桌面布局不变)', async () => {
    renderLayout();
    await screen.findByRole('button', { name: '登录' });

    const header = screen.getByRole('banner');
    const bar = header.firstElementChild as HTMLElement;
    // 窄屏:弹性横排(两侧内容定宽 + 导航弹性填充),不再等宽 1fr 挤压中区
    expect(hasClass(bar, 'flex')).toBe(true);
    expect(hasClass(bar, 'items-center')).toBe(true);
    // ≥sm:原三段网格与间距/内边距逐字保留
    expect(hasClass(bar, 'sm:grid')).toBe(true);
    expect(hasClass(bar, 'sm:grid-cols-[1fr_auto_1fr]')).toBe(true);
    expect(hasClass(bar, 'sm:gap-4')).toBe(true);
    expect(hasClass(bar, 'sm:px-4')).toBe(true);
    // 导航中区:窄屏弹性填充居中,≥sm 回到 auto 列视口居中
    const nav = screen.getByRole('navigation', { name: '公共导航' });
    const navSlot = nav.parentElement as HTMLElement;
    expect(hasClass(navSlot, 'flex-1')).toBe(true);
    expect(hasClass(navSlot, 'min-w-0')).toBe(true);
    expect(hasClass(navSlot, 'sm:flex-none')).toBe(true);
    expect(hasClass(navSlot, 'sm:justify-self-center')).toBe(true);
  });

  it('导航链接与搜索入口:窄屏收拢、桌面原样;<360px 搜索让位', async () => {
    renderLayout();
    await screen.findByRole('button', { name: '登录' });

    const nav = screen.getByRole('navigation', { name: '公共导航' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(PUBLIC_NAV_ITEMS.map((item) => item.label));
    for (const link of links) {
      expect(hasClass(link, 'px-2')).toBe(true);
      expect(hasClass(link, 'sm:px-4')).toBe(true);
      expect(hasClass(link, 'whitespace-nowrap')).toBe(true);
    }

    const search = screen.getByRole('link', { name: '搜索频道' });
    expect(hasClass(search, 'size-8')).toBe(true);
    expect(hasClass(search, 'sm:size-9')).toBe(true);
    expect(hasClass(search, 'max-[359px]:hidden')).toBe(true);
  });
});