import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Form, TextField } from 'react-aria-components';
import { Button } from '@/components/ui/button';
import { Dialog, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isFetchApiError } from '../../shared/fetch';
import { formatApiError } from '../../shared/query/error';
import { PinField } from '../../shared/ui/pin-field';
import { settingsApi, type ProfileSummary } from './shared/settings-api';

export interface ProfilePinModalProps {
  readonly profileId: string;
  readonly expectedVersion: number;
  readonly onSaved: (reply: ProfileSummary) => void;
  readonly onClose: () => void;
}

const PIN_PATTERN = /^\d{6}$/;

function formatPinSaveError(cause: unknown): string {
  if (isFetchApiError(cause)) {
    if (cause.status === 409) {
      return cause.detail !== null && cause.detail !== ''
        ? cause.detail
        : '档案已被其他操作修改，请刷新后重试';
    }
    if ((cause.status === 403 || cause.status === 423) && cause.detail !== null && cause.detail !== '') {
      return cause.detail;
    }
  }
  return formatApiError(cause);
}

export function ProfilePinModal({
  profileId,
  expectedVersion,
  onSaved,
  onClose,
}: ProfilePinModalProps): ReactNode {
  const mountedRef = useRef(true);
  const [pin, setPin] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    if (!PIN_PATTERN.test(pin)) {
      setPinError('PIN 必须为 6 位数字');
      setFormError(null);
      return;
    }
    if (ownerPassword === '') {
      setPinError(null);
      setFormError('请输入当前账号密码');
      return;
    }

    const nextPin = pin;
    const nextPassword = ownerPassword;
    setPinError(null);
    setFormError(null);
    setIsSubmitting(true);

    // Call settingsApi directly so raw PIN and ownerPassword never enter TanStack MutationCache.
    void (async () => {
      try {
        const reply = await settingsApi.patchProfile(profileId, {
          expectedVersion,
          pin: nextPin,
          clearPin: false,
          ownerPassword: nextPassword,
        });
        if (mountedRef.current) {
          setPin('');
          setOwnerPassword('');
        }
        onSaved(reply);
        if (mountedRef.current) {
          onClose();
        }
      } catch (cause: unknown) {
        if (mountedRef.current) {
          setFormError(formatPinSaveError(cause));
        }
      } finally {
        if (mountedRef.current) {
          setIsSubmitting(false);
        }
      }
    })();
  };

  // shadcn Dialog(RAC ModalOverlay/Modal/Dialog):组件由父层条件挂载,挂载即开;
  // 取消/保存成功经父层卸载。Esc/遮罩同走 onOpenChange(提交中拒绝关闭)。
  // DialogTitle = RAC Heading slot="title",弹层可访问名仍为「修改 PIN」。
  return (
    <Dialog
      isOpen
      onOpenChange={(next: boolean) => {
        if (!next && !isSubmitting) {
          onClose();
        }
      }}
      isDismissable={!isSubmitting}
      isKeyboardDismissDisabled={isSubmitting}
      showCloseButton={false}
      className="sm:max-w-sm"
      data-testid="profile-pin-modal"
    >
      <DialogHeader>
        <DialogTitle className="text-base font-semibold">修改 PIN</DialogTitle>
      </DialogHeader>
      <Form onSubmit={handleSubmit} className="flex flex-col gap-4" aria-label="修改 PIN">
        <PinField
          name="pin"
          label="新 PIN（6 位数字）"
          value={pin}
          onValueChange={(next) => {
            setPin(next);
            setPinError(null);
            setFormError(null);
          }}
          isRequired={false}
          isDisabled={isSubmitting}
          isInvalid={pinError !== null}
          errorMessage={pinError ?? undefined}
          autoFocus
        />
        <TextField
          className="flex w-full flex-col gap-1"
          value={ownerPassword}
          onChange={(next) => {
            setOwnerPassword(next);
            setFormError(null);
          }}
          isDisabled={isSubmitting}
          autoComplete="off"
        >
          <Label>当前账号密码</Label>
          <Input
            name="ownerPassword"
            type="password"
            placeholder="请输入主账号密码"
            autoComplete="current-password"
          />
        </TextField>
        {formError !== null ? (
          <p role="alert" className="text-sm text-danger" data-testid="profile-pin-error">
            {formError}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onPress={() => {
              if (!isSubmitting) {
                onClose();
              }
            }}
            isDisabled={isSubmitting}
            data-testid="profile-pin-cancel"
          >
            取消
          </Button>
          <Button
            type="submit"
            variant="default"
            size="sm"
            isDisabled={isSubmitting}
            data-testid="profile-pin-submit"
          >
            {isSubmitting ? '保存中…' : '保存'}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
