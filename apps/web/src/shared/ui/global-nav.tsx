/**
 * PublicNav · 公共导航(单一事实源)。
 *
 * 「首页 / 点播 / 直播」三个观看页入口,由 PublicLayout 与 SettingsLayout 的
 * AppHeader 共用:同一份菜单在**每一个页面**都视口居中、同一横坐标,样式与公共
 * 观看布局完全一致(react-router NavLink 自动携带 aria-current 激活态)。
 *
 * 样式(2026-11-23,照站点导航视觉基线):纯文字链接,无图标、无整块胶囊底 ——
 * 未激活 = muted,悬停 = 提亮 + 轻底色,激活 = 正文色 + 琥珀下划线。
 *
 * landmark 名称「公共导航」被 e2e(foundation-smoke / public-browse-guest /
 * online-vod-global)钉住,改名须同步。
 */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { VOD_ENABLED } from '../feature-flags';

/** 公共导航全量项(单一事实源);`/` 用 end 避免所有路由都命中首页激活态 */
const ALL_NAV_ITEMS = [
  { to: '/', label: '首页', end: true, requiresVod: false },
  { to: '/vod', label: '点播', end: false, requiresVod: true },
  { to: '/live', label: '直播', end: false, requiresVod: false },
] as const;

/**
 * 当前生效的导航项:v1 只做直播时过滤掉「点播」(feature-flags.ts),
 * 项定义本身保留,翻开关即恢复;PUBLIC_NAV_ITEMS 供测试/其它调用方读取同一事实源。
 */
export const PUBLIC_NAV_ITEMS = ALL_NAV_ITEMS.filter((item) => !item.requiresVod || VOD_ENABLED);

export function PublicNav({ className = '' }: { className?: string }): ReactNode {
  return (
    <nav aria-label="公共导航" className={`flex items-center gap-1 sm:gap-2 ${className}`}>
      {PUBLIC_NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            /* 窄屏内边距收一档(px-2),360px 起与顶栏搜索/身份区零重叠;≥sm 不变 */
            `relative whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:px-4 ${
              isActive
                ? 'text-foreground'
                : 'text-muted hover:bg-foreground/5 hover:text-foreground'
            }`
          }
        >
          {({ isActive }) => (
            <>
              {item.label}
              {isActive ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 -bottom-0.5 h-0.5 rounded-full bg-accent sm:inset-x-4"
                />
              ) : null}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}