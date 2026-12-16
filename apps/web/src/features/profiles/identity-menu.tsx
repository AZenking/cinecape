/**
 * 顶栏身份菜单(T042;ui.md §2「右侧身份状态」逐字对照)—— 独立导出组件,
 * 由布局层(PublicLayout,US1 所有)挂载;本组件自足实现全部状态:
 *
 * - session restoring = 轻量恢复状态(不遮挡公共区);
 * - 游客 = 登录按钮(经 useAuthAction 打开统一受控弹层);
 * - 登录未选档 = 账号 + 「选择 Profile」入口(bootstrapRequired 时先首建);
 * - 已选档 = 头像菜单(切档 / 设置 / 退出);档案详情入口在设置侧栏顶部。
 *   隐藏入口不替代 API 校验(FR-005/US7;/settings 路由权限最终由服务端 API 校验)。
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useOptionalSession } from '../../app/session-provider';
import { useOptionalAuthAction } from '../../app/action-coordinator';
import { PERSONAL_PREFS_ENABLED } from '../../shared/feature-flags';
import { ProfileAvatar, profileAvatarColor } from './profile-avatar';

export function IdentityMenu(): ReactNode {
  const sessionContext = useOptionalSession();
  const auth = useOptionalAuthAction();

  if (sessionContext === null || auth === null) {
    return null;
  }

  const { status, session, logout } = sessionContext;

  // 轻量恢复状态:仅文字提示,不遮挡公共区(ui.md §2)
  if (status === 'restoring') {
    return (
      <span className="text-sm text-muted" role="status">
        恢复中…
      </span>
    );
  }

  // 游客:登录入口
  if (status !== 'authenticated' || session === null) {
    return (
      <Button size="sm" variant="default" className="rounded-full px-3 sm:px-4" onPress={() => auth.startLogin()}>
        登录
      </Button>
    );
  }

  // 登录未选档:账号 + 明确的选择入口(bootstrapRequired 时协调器先引导首建)
  if (session.activeProfile === null) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted">{session.account.username}</span>
        <Button size="sm" variant="secondary" onPress={() => auth.startProfileSelection()}>
          选择 Profile
        </Button>
        <Button size="sm" variant="ghost" onPress={() => void logout()}>
          退出
        </Button>
      </div>
    );
  }

  // 已选档:账号 + 头像/名称菜单(切档/设置/退出)
  const profile = session.activeProfile;
  return (
    <DropdownMenuTrigger>
      {/* 触发器观感取迁移前视觉基线:无固定高度/无 hover 底/常规字重,
          仅头像+姓名的紧凑行内按钮 */}
      <Button
        variant="ghost"
        className="h-auto gap-2 rounded px-2 py-1 font-normal hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus data-[hovered=true]:bg-transparent md:h-auto"
        aria-label={`身份菜单:${profile.name}`}
      >
        {/* 022：头像三态统一渲染（预置图标 / 上传图片 / 首字），可读名由相邻姓名承担 */}
        <ProfileAvatar avatar={profile.avatar} name={profile.name} color={profileAvatarColor(profile)} size="xs" />
        {/* 窄屏(<sm)仅头像:姓名字段让位导航/搜索,避免 360–640px 顶栏重叠;
            可读名由触发器 aria-label 承担,桌面姓名照常呈现 */}
        <span className="hidden text-sm sm:inline">{profile.name}</span>
      </Button>
      <DropdownMenu
        placement="bottom end"
        className="max-w-[48svw] md:min-w-55"
        aria-label="身份菜单"
        onAction={(key) => {
          if (key === 'switch') {
            auth.startProfileSelection();
          } else if (key === 'settings') {
            auth.startSettings(profile.isMain ? '/settings/account' : PERSONAL_PREFS_ENABLED ? '/settings/playback' : '/settings/profile');
          } else if (key === 'logout') {
            void logout();
          }
        }}
      >
        <DropdownMenuItem id="account" isDisabled>
          {session.account.username}
        </DropdownMenuItem>
        <DropdownMenuItem id="settings">设置</DropdownMenuItem>
        <DropdownMenuItem id="switch">切换 Profile</DropdownMenuItem>
        <DropdownMenuItem id="logout">退出登录</DropdownMenuItem>
      </DropdownMenu>
    </DropdownMenuTrigger>
  );
}

/**
 * 接线说明(由 lead 在 PublicLayout 右上插槽替换占位按钮):
 *   import { IdentityMenu } from '../features/profiles/identity-menu';
 *   …
 *   <IdentityMenu />
 * (PublicLayout 本文件由 US1 独占,本任务不改动 —— 见最终报告接线点。)
 */
