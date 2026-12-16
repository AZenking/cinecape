import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isFetchApiError } from '../../shared/fetch';
import { formatApiError } from '../../shared/query/error';
import { useAppMutation } from '../../shared/query/hooks';
import { queryKeys } from '../../shared/query/keys';
import { patchOwnAvatar, uploadAvatar, type OwnAvatarReply } from '../profiles/avatar-api';
import { AvatarPicker } from '../profiles/avatar-picker';
import type { AvatarColor } from '../profiles/avatar-presets';

export interface ProfileAvatarModalProps {
  readonly initialAvatar: string | null;
  readonly profileName: string;
  readonly roleColor: AvatarColor;
  readonly expectedVersion: number;
  readonly onSaved: (reply: OwnAvatarReply) => void;
  readonly onRefreshSession: () => Promise<void>;
  readonly onClose: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function formatAvatarSaveError(cause: unknown): string {
  if (isFetchApiError(cause) && cause.status === 409) {
    return cause.detail !== null && cause.detail !== ''
      ? cause.detail
      : '档案已被其他操作修改，请刷新后重试';
  }
  return formatApiError(cause);
}

export function ProfileAvatarModal({
  initialAvatar,
  profileName,
  roleColor,
  expectedVersion,
  onSaved,
  onRefreshSession,
  onClose,
}: ProfileAvatarModalProps): ReactNode {
  const mountedRef = useRef(true);
  const [draftAvatar, setDraftAvatar] = useState<string | null>(initialAvatar);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const saveAvatar = useAppMutation({
    domain: 'profile',
    feedback: 'confirmed',
    mutationFn: (vars: { avatar: string | null; expectedVersion: number }) => patchOwnAvatar(vars),
    invalidate: [queryKeys.settings.profiles()],
    onToast: () => undefined,
  });

  const isSavingActive = isSaving || saveAvatar.isPending;
  const isBusy = isSavingActive || isUploading;
  const unchanged = draftAvatar === initialAvatar;

  const handleUploadFile = async (file: File): Promise<string> => {
    setIsUploading(true);
    setError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const reply = await uploadAvatar({ filename: file.name, data: dataUrl });
      return reply.url;
    } finally {
      if (mountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  const handleSave = async (): Promise<void> => {
    if (isBusy || unchanged) {
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const reply = await saveAvatar.mutateAsync({
        avatar: draftAvatar,
        expectedVersion,
      });
      onSaved(reply);
      try {
        await onRefreshSession();
      } catch {
        // Server already confirmed the avatar change; ignore session refresh errors here.
      }
      if (mountedRef.current) {
        onClose();
      }
    } catch (cause: unknown) {
      if (mountedRef.current) {
        setError(formatAvatarSaveError(cause));
      }
    } finally {
      if (mountedRef.current) {
        setIsSaving(false);
      }
    }
  };

  // shadcn Dialog(RAC ModalOverlay/Modal/Dialog):组件由父层条件挂载,挂载即开;
  // 取消/保存成功经父层卸载。Esc/遮罩同走 onOpenChange(busy 时拒绝关闭)。
  // DialogTitle = RAC Heading slot="title",弹层可访问名仍为「修改头像」。
  return (
    <Dialog
      isOpen
      onOpenChange={(next: boolean) => {
        if (!next && !isBusy) {
          onClose();
        }
      }}
      isDismissable={!isBusy}
      isKeyboardDismissDisabled={isBusy}
      showCloseButton={false}
      className="sm:max-w-md"
      data-testid="profile-avatar-modal"
    >
      <DialogHeader>
        <DialogTitle className="text-base font-semibold">修改头像</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <AvatarPicker
          value={draftAvatar}
          name={profileName}
          color={roleColor}
          onChange={(next) => {
            setDraftAvatar(next);
            setError(null);
          }}
          isSaving={isSavingActive}
          uploadFile={handleUploadFile}
        />
        {error !== null ? (
          <p role="alert" className="text-sm text-danger" data-testid="profile-avatar-error">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onPress={() => {
            if (!isBusy) {
              onClose();
            }
          }}
          isDisabled={isBusy}
          data-testid="profile-avatar-cancel"
        >
          取消
        </Button>
        <Button
          type="button"
          variant="default"
          size="sm"
          onPress={() => void handleSave()}
          isDisabled={unchanged || isBusy}
          data-testid="profile-avatar-save"
        >
          {isSavingActive ? '保存中…' : '保存'}
        </Button>
      </div>
    </Dialog>
  );
}
