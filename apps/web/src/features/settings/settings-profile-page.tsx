/**
 * 013 个人档案偏好设置页 (T010/US1;022 头像自定义接入).
 *
 * 我的档案 (profile) - 对应路由 /settings/profile:
 * - 展示当前登录 Profile 的基本信息（昵称、头像、类型等）；
 * - 022 起头像可自助更换：预置/上传/清除 → 立即 PATCH /profile/avatar（CAS）；
 *   成功后 `session.refresh()` 让顶栏身份菜单即时同步（FR-006），并失效
 *   `settings.profiles`（管理端列表随后进入即为真值）；
 * - 昵称仍为管理端专属（013/ADR-0017），本页保持只读，不做昵称自助编辑；
 * - 页内分区使用 SettingsSection（扁平分区，DESIGN.md）；
 * - 入口在设置侧栏顶部的档案卡片。
 */
import { useState, type ReactNode } from 'react';
import { Chip } from '@heroui/react';
import { useOptionalSession } from '../../app/session-provider';
import { useAppMutation } from '../../shared/query/hooks';
import { queryKeys } from '../../shared/query/keys';
import { formatApiError } from '../../shared/query/error';
import { AvatarPicker, type AvatarPickerIdentity } from '../profiles/avatar-picker';
import { patchOwnAvatar } from '../profiles/avatar-api';
import { useSettingsPageMeta } from './settings-modules';
import { SettingsPageHeader } from './shared/settings-page-header';
import { SettingsSection } from './shared/settings-section';

export function SettingsProfilePage(): ReactNode {
  const { title } = useSettingsPageMeta();
  const session = useOptionalSession();
  const profile = session?.session?.activeProfile ?? null;

  /**
   * 头像保存（confirmed）：服务端返回自增后的 version 用于下一次 CAS；
   * 成功后刷新会话（顶栏即时更新）并失效档案列表缓存（管理端随后读取为真值）。
   * 失败：错误就地呈现，界面保持服务端旧值。
   */
  const [error, setError] = useState<string | null>(null);
  /**
   * 最近一次服务端确认的「头像 + version」。
   *
   * 为何需要：`session.refresh()` 是异步硬请求，连续两次改头像时第二次渲染仍可能
   * 读到刷新的旧 version，导致必然 409。这里把 PATCH 回包作为短期事实源：
   * 预览立即用该头像，下一次 CAS 用该 version；会话追平后自动清除。
   */
  const [confirmed, setConfirmed] = useState<{ avatar: string | null; version: number } | null>(null);
  const stale = confirmed !== null && profile !== null && profile.version < confirmed.version;
  const viewAvatar = stale ? confirmed.avatar : (profile?.avatar ?? null);
  const viewVersion = stale ? confirmed.version : (profile?.version ?? 0);

  const saveAvatar = useAppMutation({
    domain: 'profile',
    feedback: 'confirmed',
    mutationFn: (vars: { avatar: string | null; expectedVersion: number }) => patchOwnAvatar(vars),
    invalidate: [queryKeys.settings.profiles()],
    onToast: () => undefined, // 页面内就地提示，不额外弹 toast（单操作单提示）
  });

  const roleLabel = profile?.isMain
    ? '家庭主管理员'
    : profile?.type === 'child'
      ? '儿童档案'
      : '标准家庭成员';

  const roleColor: 'accent' | 'warning' | 'default' = profile?.isMain
    ? 'accent'
    : profile?.type === 'child'
      ? 'warning'
      : 'default';

  const handleAvatarChange = (next: string | null): void => {
    if (profile === null || session === null) {
      return;
    }
    setError(null);
    void saveAvatar
      .mutateAsync({ avatar: next, expectedVersion: viewVersion })
      .then((reply) => {
        setConfirmed({ avatar: reply.avatar, version: reply.version });
        // 服务端真值回填：/auth/session 是顶栏身份事实源（FR-006）。
        // 刷新失败不回滚已成功的写入（confirmed 已接管预览与下一次 CAS），
        // 仅让顶栏沿用上一份会话值——下次进入任一页面会重新取会话真值。
        void session.refresh();
      })
      .catch((cause: unknown) => {
        setError(formatApiError(cause));
      });
  };

  const identity: AvatarPickerIdentity | undefined =
    profile !== null
      ? {
          name: profile.name,
          badge: (
            <Chip color={roleColor} variant="soft" size="sm">
              {roleLabel}
            </Chip>
          ),
          subtitle: profile.isMain
            ? '主管理员档案，拥有全部管理权限'
            : profile.type === 'child'
              ? '受限儿童模式，仅可访问适龄内容'
              : '独立保存个人播放历史与界面偏好',
        }
      : undefined;

  return (
    <section aria-label={`设置 · ${title}`} className="flex flex-col gap-6" data-testid="settings-profile-page">
      <SettingsPageHeader description="查看并自定义当前激活的个人档案。" />

      {/* 个人名片与头像区 */}
      <div className="w-full">
        <SettingsSection title="个人形象">
          {profile !== null ? (
            <AvatarPicker
              value={viewAvatar}
              name={profile.name}
              color={roleColor}
              onChange={handleAvatarChange}
              isSaving={saveAvatar.isPending}
              identity={identity}
            />
          ) : (
            <p className="text-sm text-muted">尚未选择档案。</p>
          )}

          {error !== null ? (
            <p role="alert" className="text-sm text-danger" data-testid="profile-avatar-error">
              {error}
            </p>
          ) : null}
        </SettingsSection>
      </div>

      {/* 档案属性只读区 */}
      <div className="w-full">
        <SettingsSection
          title="档案详情"
          footer={
            <p className="text-sm text-muted">
              如需切换到其他家庭成员档案，请点击右上角头像菜单并选择目标档案。
              {!profile?.isMain ? ' 昵称、PIN 码与档案角色由家庭主管理员在「家庭成员」中维护。' : ''}
            </p>
          }
        >
          {profile !== null ? (
            <dl className="flex flex-col divide-y divide-separator text-sm">
              <div className="flex items-center justify-between gap-8 py-3">
                <dt className="text-sm text-muted">身份角色</dt>
                <dd className="text-right font-medium text-foreground">
                  {profile.isMain ? '主管理员档案' : profile.type === 'child' ? '受限儿童模式' : '普通家庭成员'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-8 py-3">
                <dt className="text-sm text-muted">PIN 保护</dt>
                <dd className="text-right font-medium text-foreground">
                  {profile.pinProtected ? '已开启' : '未设置'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-8 py-3">
                <dt className="text-sm text-muted">内容分级过滤</dt>
                <dd className="text-right font-medium text-foreground">
                  {profile.type === 'child' ? '已启用（仅呈现儿童与适龄内容）' : '未限制（全年龄向内容）'}
                </dd>
              </div>
            </dl>
          ) : null}
        </SettingsSection>
      </div>
    </section>
  );
}