import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Camera } from 'lucide-react';
import { useOptionalAuthAction } from '../../app/action-coordinator';
import { useOptionalSession } from '../../app/session-provider';
import type { ProfileSummary } from '../../app/session-types';
import { useAppQuery } from '../../shared/query/hooks';
import { queryKeys } from '../../shared/query/keys';
import { AVATAR_COLOR_CLASS, type AvatarColor } from '../profiles/avatar-presets';
import { ProfileAvatar } from '../profiles/profile-avatar';
import { ProfileAvatarModal } from './profile-avatar-modal';
import { ProfilePinModal } from './profile-pin-modal';
import { useSettingsPageMeta } from './settings-modules';
import { settingsApi, type PolicyDto } from './shared/settings-api';
import { SettingsPageHeader } from './shared/settings-page-header';

type ProfileDialog = 'none' | 'avatar' | 'pin';

export interface ProfileRoleMeta {
  readonly label: string;
  readonly color: AvatarColor;
}

export function resolveProfileRole(profile: Pick<ProfileSummary, 'isMain' | 'type'>): ProfileRoleMeta {
  if (profile.isMain) {
    return { label: '家庭主管理员', color: 'accent' };
  }
  if (profile.type === 'child') {
    return { label: '儿童档案', color: 'warning' };
  }
  return { label: '标准家庭成员', color: 'default' };
}

export type PolicyRating = Pick<PolicyDto, 'maxContentLevel' | 'allowUnrated'>;

export function isValidPolicy(policy: unknown): policy is PolicyRating {
  if (
    policy === null ||
    typeof policy !== 'object' ||
    Array.isArray(policy) ||
    !('maxContentLevel' in policy) ||
    !('allowUnrated' in policy)
  ) {
    return false;
  }
  return (
    typeof policy.maxContentLevel === 'number' &&
    Number.isInteger(policy.maxContentLevel) &&
    policy.maxContentLevel >= 0 &&
    policy.maxContentLevel <= 18 &&
    typeof policy.allowUnrated === 'boolean'
  );
}

export type ContentRatingState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly policy: PolicyRating }
  | { readonly kind: 'managed'; readonly profileType: ProfileSummary['type'] };

export function resolveContentRatingLabel(state: ContentRatingState): string {
  switch (state.kind) {
    case 'loading':
      return '加载中…';
    case 'error':
      return '读取失败';
    case 'managed':
      return state.profileType === 'child'
        ? '儿童分级限制（由主管理员配置）'
        : '成人档案（由主管理员配置）';
    case 'ready': {
      if (!isValidPolicy(state.policy)) {
        return '读取失败';
      }
      const { maxContentLevel, allowUnrated } = state.policy;
      if (maxContentLevel === 18 && allowUnrated) {
        return '无限制';
      }
      const base = `最高 ${maxContentLevel}+`;
      return allowUnrated ? base : `${base}（不含未分级）`;
    }
  }
}

interface ConfirmedProfilePatch {
  readonly avatar: string | null;
  readonly pinProtected: boolean;
  readonly version: number;
}

interface ProfileCardProps {
  readonly profile: ProfileSummary;
  readonly username: string;
  readonly onRefreshSession: () => Promise<void>;
  readonly onPinUpdated: () => void;
}

function ProfileCard({ profile, username, onRefreshSession, onPinUpdated }: ProfileCardProps): ReactNode {
  const [activeDialog, setActiveDialog] = useState<ProfileDialog>('none');
  // Track latest confirmed patch so rapid consecutive writes use the new CAS version before session refresh catches up.
  const [confirmed, setConfirmed] = useState<ConfirmedProfilePatch | null>(null);
  const stale = confirmed !== null && profile.version < confirmed.version;
  const viewAvatar = stale ? confirmed.avatar : profile.avatar;
  const viewPinProtected = stale ? confirmed.pinProtected : profile.pinProtected;
  const viewVersion = stale ? confirmed.version : profile.version;

  const roleMeta = resolveProfileRole(profile);

  const policyQuery = useAppQuery<PolicyDto>({
    domain: 'settings',
    queryKey: queryKeys.settings.policy(),
    queryFn: () => settingsApi.getPolicy(profile.id),
    enabled: profile.isMain,
  });

  const contentRatingState: ContentRatingState = (() => {
    if (!profile.isMain) {
      return { kind: 'managed', profileType: profile.type };
    }
    if (policyQuery.isError) {
      return { kind: 'error' };
    }
    if (policyQuery.isPending) {
      return { kind: 'loading' };
    }
    const policy: unknown = policyQuery.data;
    if (!isValidPolicy(policy)) {
      return { kind: 'error' };
    }
    if ('profileId' in policy && policy.profileId !== undefined && policy.profileId !== profile.id) {
      return { kind: 'error' };
    }
    return { kind: 'ready', policy };
  })();

  const contentRatingLabel = resolveContentRatingLabel(contentRatingState);
  return (
    <>
      <Card className="w-full gap-0 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
        <CardContent className="flex flex-col gap-0 p-0">
          <div className="flex flex-col items-center gap-3 px-6 pb-6 pt-8" data-testid="profile-hero">
            <div className="relative inline-flex">
              <ProfileAvatar
                avatar={viewAvatar}
                name={profile.name}
                color={roleMeta.color}
                size="xl"
                className="ring-2 ring-border"
              />
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label="修改头像"
                data-testid="profile-avatar-edit-trigger"
                onPress={() => setActiveDialog('avatar')}
                className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full border border-border bg-surface-secondary text-foreground shadow-md hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <h2 className="text-lg font-semibold text-foreground">{profile.name}</h2>
              <Badge
                className={`${AVATAR_COLOR_CLASS[roleMeta.color].bg} ${AVATAR_COLOR_CLASS[roleMeta.color].text} px-1.5`}
                data-testid="profile-role-badge"
              >
                {roleMeta.label}
              </Badge>
            </div>
          </div>

          <Separator />

          <dl className="flex flex-col divide-y divide-border/60 px-6 py-2 text-sm" data-testid="profile-info-list">
            <div
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:gap-6"
              data-testid="profile-info-name"
            >
              <dt className="w-24 shrink-0 text-sm text-muted sm:w-28">身份名</dt>
              <dd className="min-w-0 flex-1 text-sm font-medium text-foreground">{profile.name}</dd>
            </div>

            <div
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:gap-6"
              data-testid="profile-info-username"
            >
              <dt className="w-24 shrink-0 text-sm text-muted sm:w-28">用户名</dt>
              <dd className="min-w-0 flex-1 text-sm font-medium text-foreground">{username}</dd>
            </div>

            <div
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:gap-6"
              data-testid="profile-info-pin"
            >
              <dt className="w-24 shrink-0 text-sm text-muted sm:w-28">PIN</dt>
              <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-3 text-sm text-foreground">
                <span
                  className={viewPinProtected ? 'font-medium text-foreground' : 'font-medium text-muted'}
                  data-testid="profile-pin-status"
                >
                  {viewPinProtected ? '开启' : '未开启'}
                </span>
                {profile.isMain ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-sm font-medium text-accent hover:bg-accent/10 hover:text-accent"
                    onPress={() => setActiveDialog('pin')}
                    data-testid="profile-pin-edit-trigger"
                  >
                    修改
                  </Button>
                ) : null}
              </dd>
            </div>

            <div
              className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:gap-6"
              data-testid="profile-info-rating"
            >
              <dt className="w-24 shrink-0 text-sm text-muted sm:w-28">内容分级</dt>
              <dd
                className={
                  contentRatingState.kind === 'error'
                    ? 'min-w-0 flex-1 text-sm font-medium text-danger'
                    : contentRatingState.kind === 'loading'
                      ? 'min-w-0 flex-1 text-sm font-medium text-muted'
                      : 'min-w-0 flex-1 text-sm font-medium text-foreground'
                }
                data-testid="profile-content-rating"
              >
                {contentRatingLabel}
              </dd>
            </div>
          </dl>
        </CardContent>

        {!profile.isMain ? (
          <CardFooter className="border-t border-border/60 bg-transparent px-6 py-4" data-testid="profile-non-main-note">
            <p className="text-sm text-muted">PIN 与内容分级由主管理员在「家庭成员」中维护。</p>
          </CardFooter>
        ) : null}
      </Card>

      {activeDialog === 'avatar' ? (
        <ProfileAvatarModal
          initialAvatar={viewAvatar}
          profileName={profile.name}
          roleColor={roleMeta.color}
          expectedVersion={viewVersion}
          onSaved={(reply) => {
            setConfirmed({
              avatar: reply.avatar,
              pinProtected: viewPinProtected,
              version: reply.version,
            });
          }}
          onRefreshSession={onRefreshSession}
          onClose={() => setActiveDialog('none')}
        />
      ) : null}

      {activeDialog === 'pin' && profile.isMain ? (
        <ProfilePinModal
          profileId={profile.id}
          expectedVersion={viewVersion}
          onSaved={() => {
            setActiveDialog('none');
            onPinUpdated();
          }}
          onClose={() => setActiveDialog('none')}
        />
      ) : null}
    </>
  );
}

interface PinResetTransition {
  readonly previousProfileId: string;
  readonly previousVersion: number;
  readonly sawCleared: boolean;
}

export function SettingsProfilePage(): ReactNode {
  const { title } = useSettingsPageMeta();
  const authAction = useOptionalAuthAction();
  const navigate = useNavigate();
  const sessionContext = useOptionalSession();
  const activeSession = sessionContext?.session ?? null;
  const profile = activeSession?.activeProfile ?? null;
  const [pinReset, setPinReset] = useState<PinResetTransition | null>(null);

  const isPinResetResolved =
    pinReset !== null &&
    profile !== null &&
    (pinReset.sawCleared ||
      profile.id !== pinReset.previousProfileId ||
      profile.version > pinReset.previousVersion);

  const showPinResetNotice = pinReset !== null && !isPinResetResolved;

  useEffect(() => {
    if (pinReset === null) {
      return;
    }
    if (profile === null) {
      if (!pinReset.sawCleared) {
        setPinReset((prev) =>
          prev !== null && !prev.sawCleared ? { ...prev, sawCleared: true } : prev,
        );
      }
      return;
    }
    if (isPinResetResolved) {
      setPinReset(null);
    }
  }, [pinReset, profile, isPinResetResolved]);

  const handlePinSaved = (): void => {
    if (profile === null) {
      return;
    }
    setPinReset({
      previousProfileId: profile.id,
      previousVersion: profile.version,
      sawCleared: false,
    });
    if (sessionContext !== null) {
      void Promise.resolve(sessionContext.refresh()).catch(() => {});
    }
  };

  const handleReselectProfile = (): void => {
    if (authAction !== null) {
      authAction.startProfileSelection('/settings/profile');
      return;
    }
    void navigate('/');
  };

  return (
    <section aria-label={`设置 · ${title}`} className="flex flex-col gap-6" data-testid="settings-profile-page">
      <SettingsPageHeader description={null} />

      {showPinResetNotice ? (
        <Card
          role="status"
          className="w-full gap-0 rounded-2xl border border-border/60 p-0 shadow-none ring-0"
          data-testid="profile-pin-updated-notice"
        >
          <CardContent className="flex flex-col items-start gap-4 px-6 py-8">
            <div className="flex flex-col gap-1.5">
              <h2 className="text-base font-semibold text-foreground">PIN 已更新</h2>
              <p className="text-sm text-muted">
                为保障安全，当前档案已退出锁定，请使用新 PIN 重新进入档案。
              </p>
            </div>
            <Button
              type="button"
              variant="default"
              size="sm"
              onPress={handleReselectProfile}
              data-testid="profile-reselect-action"
            >
              重新选择档案
            </Button>
          </CardContent>
        </Card>
      ) : profile !== null && activeSession !== null && sessionContext !== null ? (
        <ProfileCard
          key={profile.id}
          profile={profile}
          username={activeSession.account.username}
          onRefreshSession={sessionContext.refresh}
          onPinUpdated={handlePinSaved}
        />
      ) : (
        <Card className="w-full gap-0 rounded-2xl border border-border/60 p-0 shadow-none ring-0">
          <CardContent className="px-6 py-8">
            <p className="text-sm text-muted">尚未选择档案。</p>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
