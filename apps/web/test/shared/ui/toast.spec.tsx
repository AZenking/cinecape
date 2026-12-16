import { afterEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { AppToastRegion, useAppToast, type AppToast } from '../../../src/shared/ui/toast';

/**
 * AppToastRegion 契约——useAppToast(Sonner)的文案必须经应用根部唯一挂载的
 * AppToastRegion 显示(断言统一经 data-testid="app-toast-region")。
 */

afterEach(() => {
  toast.dismiss();
});

/** 触发探针:经真实 hook 调用,不 mock 队列(断言用户可见文案) */
function ToastProbe({ fire }: { fire: (t: AppToast) => void }): ReactNode {
  const appToast = useAppToast();
  return (
    <button type="button" onClick={() => fire(appToast)}>
      触发提示
    </button>
  );
}

function renderWithRegion(fire: (t: AppToast) => void): void {
  render(
    <>
      <AppToastRegion />
      <ToastProbe fire={fire} />
    </>,
  );
  act(() => {
    screen.getByRole('button', { name: '触发提示' }).click();
  });
}

describe('AppToastRegion(Sonner)', () => {
  it('useAppToast().success 经 Sonner 显示文案', async () => {
    renderWithRegion((t) => t.success('家庭设置已保存'));
    await waitFor(() =>
      expect(screen.getByTestId('app-toast-region')).toHaveTextContent('家庭设置已保存'),
    );
  });

  it('info 语义:useAppToast().info 经 Sonner 显示文案', async () => {
    renderWithRegion((t) => t.info('即将开始《夹具节目》开播提醒'));
    await waitFor(() =>
      expect(screen.getByTestId('app-toast-region')).toHaveTextContent('即将开始《夹具节目》开播提醒'),
    );
  });
});