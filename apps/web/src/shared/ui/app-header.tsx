/**
 * AppHeader · 全站唯一顶栏(单一事实源)。
 *
 * 需求(2026-11-23,照站点导航视觉基线):
 * - **悬浮圆角导航条**:吸顶 + 发丝描边 + 半透明毛玻璃,左右各留视口内边距,
 *   整条铺满视口宽度(100%),不进入「侧栏右侧」的内容列 —— 任何页面都不被挤窄/裁切;
 * - 三段网格 [1fr auto 1fr]:最左 logo / 菜单名称视口居中 / 最右操作
 *   (搜索按钮 + 登录按钮或头像菜单);两侧等宽保证菜单在**每一个页面**都落在同一横坐标;
 * - 高度经 `--app-header-h` 对外暴露:布局根节点挂 APP_HEADER_HEIGHT_CLASS,
 *   侧栏/抽屉即可 `top-[var(--app-header-h)]` 吸附在导航条下沿(不写魔法数)。
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Search } from 'lucide-react';
import { BrandLogo } from './brand-logo';
import { PublicNav } from './global-nav';

/**
 * 顶栏**可见下沿**(悬浮导航条底边)距视口顶部 = header py-2(8px) + 导航条 h-16(64px)。
 * 布局根节点必须挂上,`top-[var(--app-header-h)]` 才有值 —— 侧栏/抽屉据此吸在导航条
 * 下沿,而不是写死 72px;改 h-16 时同步这一个常量即可全站跟随。
 */
export const APP_HEADER_HEIGHT_CLASS = '[--app-header-h:4.5rem]';

export interface AppHeaderProps {
  /** 左区;缺省 = 品牌(映岬 Cinecape)回首页。 */
  readonly leading?: ReactNode;
  /** 中区;缺省 = 公共导航(首页/点播/直播)。 */
  readonly nav?: ReactNode;
  /** 最右侧操作;缺省留空 —— 由布局注入身份菜单(shared 不反向依赖 features)。 */
  readonly trailing?: ReactNode;
}

/** 品牌入口(左区缺省内容):图形标识 + 中英文字标,回首页。 */
export function HeaderBrand(): ReactNode {
  return (
    <Link
      to="/"
      aria-label="映岬 Cinecape"
      className="group flex min-w-0 items-center gap-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-accent to-accent-glow shadow-lg shadow-accent/30 transition-transform group-hover:scale-105">
        <BrandLogo />
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-background bg-danger"
        />
      </span>
      <span className="hidden min-w-0 flex-col leading-tight md:flex">
        <span className="truncate text-[0.95rem] font-black tracking-wide text-foreground">
          映岬 <span className="text-accent">Cinecape</span>
        </span>
        <span className="truncate font-mono text-3xs tracking-widest text-muted">CINEMA IPTV</span>
      </span>
    </Link>
  );
}

/** 顶栏搜索入口:直达频道库的搜索框(/live/channels 的 ?q= 搜索)。 */
function HeaderSearch(): ReactNode {
  return (
    <Link
      to="/live/channels"
      aria-label="搜索频道"
      title="搜索频道"
      /* 窄屏收一档尺寸让位导航与身份区;<360px 隐藏,搜索仍可从频道库页面进入 */
      className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-foreground/5 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus max-[359px]:hidden sm:size-9"
    >
      <Search aria-hidden="true" className="size-4" />
    </Link>
  );
}

export function AppHeader({ leading, nav, trailing }: AppHeaderProps = {}): ReactNode {
  return (
    /* 满宽 + 吸顶:整条只在视口坐标里定位,不受侧栏/内容区宽度影响 */
    <header className="sticky top-0 z-40 w-full shrink-0 px-2 py-2 sm:px-4 lg:px-6">
      {/* 悬浮圆角导航条:发丝描边 + 毛玻璃。
          ≥sm:三段网格 [1fr auto 1fr] 保证菜单视口居中(桌面布局不变);
          <sm:弹性横排 —— 等宽 1fr 侧栏在 360–640px 会挤占中区导致导航与搜索
          边界盒重叠,改为「品牌/身份两侧按内容定宽 + 导航居中弹性填充」,
          配合导航窄屏内边距收拢,360px 起零重叠、零页面横向溢出。 */}
      <div className="flex h-16 w-full min-w-0 items-center gap-1.5 rounded-2xl border border-border bg-background/70 px-2.5 shadow-lg shadow-background/20 backdrop-blur-2xl sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-4 sm:px-4">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:justify-self-start">{leading ?? <HeaderBrand />}</div>
        <div className="flex min-w-0 flex-1 items-center justify-center sm:flex-none sm:justify-self-center">{nav ?? <PublicNav />}</div>
        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:justify-self-end">
          <HeaderSearch />
          <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px bg-border sm:block" />
          {trailing}
        </div>
      </div>
    </header>
  );
}