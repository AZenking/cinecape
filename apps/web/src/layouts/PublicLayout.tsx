/**
 * 公共布局(T010;005 Phase 2)。
 *
 * - 顶部品牌「映岬 Cinecape」回首页;左侧 首页/点播/直播 为真实 NavLink(react-router,
 *   自动带 aria-current);右侧登录入口插槽 —— 本阶段为静态占位按钮,由 US2
 *   (T042 身份菜单 / T043 ActionCoordinator 统一登录意图)接管(ui.md §2)。
 * - 本布局不被 RequireSession 包裹(ui.md §1):游客直达、刷新可加载;
 *   登录/选档弹层由 T040/T043 挂在 app/providers 插槽,不在此引入会话依赖。
 * - 样式仅用 @heroui/styles 语义 token 工具类(background/foreground/muted/accent/
 *   border/focus;HEROUI-NOTES §2.4),暗色基调由根元素 dark 类 + globals.css 提供;
 *   深度响应式(768 窄窗收拢、身份菜单)归 US5/Polish,本阶段保证宽窗横排导航。
 */
import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { IdentityMenu } from '../features/profiles/identity-menu';
import { AppHeader, APP_HEADER_HEIGHT_CLASS } from '../shared/ui/app-header';

/**
 * 公共布局宽度策略(统一基准):
 * - 布局壳(**顶栏 + 内容区**)一律铺满视口,不再整体限宽 —— 三个观看页
 *   (直播/节目单/点播)都是数据密集页,统一宽度才有一致体感;
 * - 阅读型内容各自在页面内约束(`max-w-6xl` 等),而不是让整个壳变窄:
 *   这样「壳宽一致」与「内容易读」不互相牺牲。
 */
export interface PublicLayoutProps {
  /**
   * 满屏变体:根高度锁定为一屏(dvh),内容区在页面内部滚动。
   * 供需要「铺满可视高度」的数据密集页(节目单)使用;普通阅读页保持自然高度。
   */
  readonly fill?: boolean;
}

export function PublicLayout({ fill = false }: PublicLayoutProps = {}): ReactNode {
  return (
    <div
      className={`${
        fill ? 'flex h-dvh min-h-0 flex-col overflow-hidden' : 'flex min-h-screen flex-col'
      } ${APP_HEADER_HEIGHT_CLASS}`}
    >
      {/* 环境辉光(照原型:顶部琥珀径向光斑,纯装饰、不可交互) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-[20%] left-1/2 h-[500px] w-[1000px] -translate-x-1/2 rounded-full bg-gradient-to-b from-accent/15 via-accent-glow/10 to-transparent blur-[140px]" />
      </div>

      {/* 全站同一顶栏(shared/ui AppHeader):100% 视口宽、导航视口居中、不被容器裁切 */}
      <AppHeader trailing={<IdentityMenu />} />
      {/* min-h-0 + flex:让「需铺满视口」的页面(节目单)能拿到确定高度并内部滚动 */}
      <main
        className={`mx-auto flex w-full flex-col px-4 py-6 lg:px-6 ${
          fill ? 'min-h-0 flex-1 overflow-hidden' : 'flex-1'
        }`}
      >
        <Outlet />
      </main>
      {/* 020 TMDB 署名（API Terms §3）：全公共页面常驻；fill 页面 footer 不参与内部滚动 */}
      <footer className="shrink-0 border-t border-border/40 bg-transparent px-3 py-1.5">
        <div className="mx-auto flex w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-2xs text-muted/75">
          <img
            src="/brand/tmdb.svg"
            alt="TMDB"
            loading="lazy"
            decoding="async"
            className="h-2.5 w-auto opacity-60"
          />
          <span className="leading-tight">本应用使用 TMDB 与 TMDB API，但未获 TMDB 认可、认证或批准。</span>
          <a
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
            className="rounded underline decoration-border/60 underline-offset-2 hover:text-foreground/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            themoviedb.org
          </a>
        </div>
      </footer>
    </div>
  );
}
