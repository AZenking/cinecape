import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { AppToastRegion } from '../../../src/shared/ui';
import { useProgrammeReminder } from '../../../src/features/live/hooks/use-programme-reminder';

/**
 * 开播提醒 hook 的 Toast 覆盖面(迁移补测):预约 success / 取消 info /
 * 到点「即将开始」info 三条提示必须经 AppToastRegion(Sonner 同一队列)可见。
 * 存储/翻转行为由 programme-reminder.spec.tsx 经 ChannelTile 钉面,此处只钉提示。
 */

const STORAGE_KEY = 'hmp.live.programme-reminders';
const KEY = 'pg-reminder-toast';
const TITLE = '提醒提示测试节目';

function ReminderProbe({ startsAt }: { readonly startsAt: string | null }) {
  const { reminded, toggle } = useProgrammeReminder(KEY, TITLE, startsAt);
  return (
    <button type="button" aria-pressed={reminded} onClick={toggle}>
      {reminded ? '取消提醒' : '预约提醒'}
    </button>
  );
}

function renderProbe(startsAt: string | null = null) {
  return render(
    <>
      <AppToastRegion />
      <ReminderProbe startsAt={startsAt} />
    </>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  toast.dismiss();
});

describe('useProgrammeReminder · Toast 提示', () => {
  it('预约:success 提示「已预约《节目》开播提醒」经 toast 区域可见', async () => {
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: '预约提醒' }));
    expect(await screen.findByTestId('app-toast-region')).toHaveTextContent(`已预约《${TITLE}》开播提醒`);
  });

  it('取消:info 提示「已取消《节目》开播提醒」经 toast 区域可见', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([KEY]));
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: '取消提醒' }));
    expect(await screen.findByTestId('app-toast-region')).toHaveTextContent(`已取消《${TITLE}》开播提醒`);
  });

  it('页面驻留到点:info 提示「《节目》即将开始」经 toast 区域可见', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([KEY]));
    const startsAt = new Date(Date.now() + 40).toISOString();
    renderProbe(startsAt);
    // 到点提示由 40ms 定时器触发:等文案出现,再钉其落在 toast 区域内
    const notice = await screen.findByText(`《${TITLE}》即将开始`);
    expect(screen.getByTestId('app-toast-region')).toContainElement(notice);
  });
});
