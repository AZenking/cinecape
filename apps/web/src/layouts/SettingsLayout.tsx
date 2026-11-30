/**
 * SettingsLayout
 *
 * 设置中心的布局基准与 Figma HeroUI Kit 保持一致：
 * - 桌面端为 256px 侧栏 + 自适应内容区；侧栏使用 HeroUI Surface/ListBox；
 * - 页面主体使用统一 864px 内容轨道，页头与 Card 的间距遵循 4px rhythm；
 * - 窄屏折叠为菜单按钮，所有导航仍由当前 URL 派生；
 * - 顶栏是**整屏**顶栏(shared/ui AppHeader,100% 视口宽),常驻公共导航(首页/点播/直播,
 *   与观看页同源),从设置直达观看页;顶栏不放进「侧栏右侧」的内容列 —— 否则菜单会被
 *   侧栏挤窄、左端看起来像被裁掉。侧栏吸附在顶栏下沿(sticky top:--app-header-h)；
 * - 管理授权事实仍来自 SettingsAccessProvider，未保存提示与登出确认保留。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { LogOut, Menu } from 'lucide-react';
import { Alert, Button, Header, Label, ListBox, Modal, Surface } from '@heroui/react';
import { useOptionalSession } from '../app/session-provider';
import { IdentityMenu } from '../features/profiles/identity-menu';
import { ProfileAvatar, profileAvatarColor } from '../features/profiles/profile-avatar';
import { SettingsAccessProvider, useSettingsAccess } from '../features/settings/settings-access-provider';
import { UnsavedGuardProvider } from '../features/settings/shared/unsaved-guard';
import {
  getVisibleSettingsGroups,
  settingsModulePath,
  useSettingsPageMeta,
  type SettingsModuleGroupView,
  type SettingsModuleKey,
} from '../features/settings/settings-modules';
import { useMediaQuery } from '../shared/hooks';
import { AppHeader, APP_HEADER_HEIGHT_CLASS, HeaderBrand } from '../shared/ui/app-header';

export interface SettingsLayoutProps {
  /** 可选注入 isMainProfile 覆盖 (用于测试或显式指定) */
  readonly isMainProfile?: boolean;
}

function SettingsSubmenu({
  isMainProfile,
  onNavigate,
  mobile = false,
}: {
  isMainProfile: boolean;
  onNavigate?: () => void;
  mobile?: boolean;
}): ReactNode {
  const session = useOptionalSession();
  const navigate = useNavigate();
  const current = useSettingsPageMeta();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const groups = getVisibleSettingsGroups(isMainProfile);
  const mainGroups = groups.filter((group) => group.key !== 'system');
  const footerGroups = groups.filter((group) => group.key === 'system');

  const handleLogout = (): void => {
    setLogoutConfirmOpen(false);
    void session?.logout?.();
  };

  const activeProfile = session?.session?.activeProfile;
  const profileName = activeProfile?.name || (isMainProfile ? '主管理员' : '家庭成员');

  const renderSection = (group: SettingsModuleGroupView): ReactNode => (
    <ListBox.Section
      key={group.key}
      aria-label={group.label}
      data-testid={`settings-group-${group.key}`}
    >
      <Header className="flex w-full flex-col px-3 pb-2 pt-6">
        <span className="text-2xs font-normal leading-4 text-muted">{group.label}</span>
      </Header>
      {group.modules.map((module) => (
        <ListBox.Item
          key={module.key}
          id={module.key}
          textValue={module.title}
          aria-label={module.title}
          className="relative flex min-h-9 items-center rounded-lg px-3 text-sm text-muted outline-none transition-colors before:absolute before:left-0 before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-transparent hover:bg-white/[0.04] data-[selected=true]:bg-white/[0.06] data-[selected=true]:font-medium data-[selected=true]:text-foreground data-[selected=true]:before:bg-accent"
        >
          <Label className="text-sm leading-6">{module.title}</Label>
        </ListBox.Item>
      ))}
    </ListBox.Section>
  );

  const navigateOnSelection = (keys: 'all' | Set<SettingsModuleKey | string | number>): void => {
    if (keys === 'all') {
      return;
    }
    const key = keys.values().next().value;
    if (key === undefined) {
      return;
    }
    void navigate(settingsModulePath(String(key) as SettingsModuleKey));
    onNavigate?.();
  };

  return (
    <Surface
      variant="default"
      className={`flex h-full min-h-0 flex-col rounded-none shadow-none ${
        mobile ? 'bg-surface px-5 py-5' : 'border-r border-white/[0.06] bg-transparent px-5 py-6'
      }`}
    >
      <nav aria-label="设置子菜单" className="flex min-h-0 flex-1 flex-col">
{/* 品牌已上移到整屏 AppHeader(100% 宽),侧栏不再重复 logo;
            这里只交代「这是设置」与当前档案。 */}
        <div className="mb-6 flex min-w-0 flex-col gap-1 px-3">
          <span className="text-sm font-semibold leading-5 text-foreground">设置</span>
          <span className="flex min-w-0 items-center gap-2">
            {activeProfile !== undefined && activeProfile !== null ? (
              <ProfileAvatar
                avatar={activeProfile.avatar}
                name={activeProfile.name}
                color={profileAvatarColor(activeProfile)}
                size="xs"
              />
            ) : null}
            <span className="truncate text-sm leading-4 text-muted" title={profileName}>
              {profileName} · {isMainProfile ? '家庭主管理员' : '家庭成员'}
            </span>
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {mainGroups.length > 0 ? (
            <ListBox
              aria-label="设置模块"
              className="w-full"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[current.key]}
              onSelectionChange={navigateOnSelection}
            >
              {mainGroups.map(renderSection)}
            </ListBox>
          ) : null}
        </div>

        <div className="mt-4 flex flex-col border-t border-white/[0.06] pb-1 pt-3">
          {footerGroups.length > 0 ? (
            <ListBox
              aria-label="设置模块 · 账号"
              className="w-full"
              selectionMode="single"
              disallowEmptySelection
              selectedKeys={[current.key]}
              onSelectionChange={navigateOnSelection}
            >
              {footerGroups.map(renderSection)}
            </ListBox>
          ) : null}
          <Button
            variant="ghost"
            className="mt-2 w-fit justify-start rounded-lg px-3 text-sm text-muted hover:text-foreground"
            onPress={() => setLogoutConfirmOpen(true)}
            data-testid="sidebar-logout"
          >
            <LogOut aria-hidden="true" className="size-4" />
            退出登录
          </Button>
        </div>
      </nav>

      {logoutConfirmOpen ? (
        <Modal.Backdrop
          isOpen
          onOpenChange={(open) => {
            if (!open) {
              setLogoutConfirmOpen(false);
            }
          }}
          data-testid="logout-confirm-overlay"
        >
          <Modal.Container placement="center" size="xs">
            <Modal.Dialog role="alertdialog" aria-label="退出登录" className="gap-3">
              <h2 className="text-base font-semibold text-foreground">退出登录</h2>
              <p role="alert" className="text-sm text-muted">
                确认退出当前账号？退出后需重新登录才能继续观看。
              </p>
              <div className="mt-1 flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() => setLogoutConfirmOpen(false)}
                  data-testid="logout-cancel"
                  autoFocus
                >
                  取消
                </Button>
                <Button variant="danger" size="sm" onPress={handleLogout} data-testid="logout-confirm">
                  退出登录
                </Button>
              </div>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      ) : null}
    </Surface>
  );
}

function SettingsShell({ isMainProfile: propIsMainProfile }: SettingsLayoutProps): ReactNode {
  const access = useSettingsAccess();
  const { pathname } = useLocation();
  const isWideLayout =
    pathname === '/settings/epg' ||
    pathname === '/settings/iptv';
  const useSession = useOptionalSession();
  const wide = useMediaQuery('(min-width: 900px)');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  const isMainProfile =
    propIsMainProfile !== undefined ? propIsMainProfile : useSession === null ? true : access.isMainProfile;

  return (
    <div className={`flex min-h-screen flex-col bg-background text-foreground ${APP_HEADER_HEIGHT_CLASS}`}>
      {/*
        整屏顶栏(与观看页同一份 AppHeader):宽 100% 视口、导航视口居中;
        从 /live 等页面进入设置时,菜单栏不位移、不被侧栏裁切。
        宽屏左区给「设置」分区标识;窄屏收拢为菜单按钮(侧栏折叠为抽屉)。
      */}
      <AppHeader
        leading={
          <div className="flex min-w-0 items-center gap-1.5">
            <HeaderBrand />
            {wide ? null : (
              /* 窄屏收拢为图标按钮(与浮动导航条同一套圆形按钮语言),省出菜单居中所需宽度 */
              <Button
                isIconOnly
                size="sm"
                variant="secondary"
                aria-label="菜单"
                aria-expanded={menuOpen}
                aria-controls="settings-submenu"
                onPress={() => setMenuOpen((open) => !open)}
              >
                <Menu aria-hidden="true" className="size-4" />
              </Button>
            )}
          </div>
        }
        trailing={<IdentityMenu />}
      />

      {/* 顶栏之下的两栏:左侧子菜单(吸附在顶栏下沿)+ 右侧内容 */}
      <div className="flex min-h-0 flex-1">
        {wide ? (
          <aside
            className="sticky top-[var(--app-header-h)] h-[calc(100dvh-var(--app-header-h))] w-[220px] shrink-0 self-start min-[900px]:w-[256px]"
            data-testid="settings-sidebar"
          >
            <SettingsSubmenu isMainProfile={isMainProfile} />
          </aside>
        ) : null}

        <div className="min-w-0 flex-1">
          {access.unsavedNotice ? (
            <div className="mx-auto w-full max-w-[960px] px-6 pt-6 sm:px-8 lg:px-12">
              <Alert status="warning" data-testid="settings-access-lost-notice">
                <Alert.Content>
                  <Alert.Title>检测到管理授权变化,编辑未保存</Alert.Title>
                  <Alert.Description>请通过右上角头像菜单重新选择主管理员档案后再核对最新配置。</Alert.Description>
                </Alert.Content>
              </Alert>
            </div>
          ) : null}

          {!wide && menuOpen ? (
            <div
              id="settings-submenu"
              className="fixed inset-x-0 top-[var(--app-header-h)] z-30 max-h-[calc(100dvh-var(--app-header-h))] overflow-y-auto border-b border-border/30 bg-background/95 shadow-xl backdrop-blur-md"
            >
              <SettingsSubmenu isMainProfile={isMainProfile} mobile onNavigate={() => setMenuOpen(false)} />
            </div>
          ) : null}

          <main className="min-w-0">
            <UnsavedGuardProvider>
              <div
                className={`w-full px-6 py-8 sm:px-8 sm:py-10 ${
                  isWideLayout ? 'max-w-[1200px] lg:px-10' : 'max-w-[880px] lg:px-10 lg:py-10'
                }`}
              >
                <Outlet />
              </div>
            </UnsavedGuardProvider>
          </main>
        </div>
      </div>
    </div>
  );
}

export function SettingsLayout(props: SettingsLayoutProps): ReactNode {
  return (
    <SettingsAccessProvider>
      <SettingsShell {...props} />
    </SettingsAccessProvider>
  );
}
