import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvatarPicker } from '../../../src/features/profiles/avatar-picker';
import { AVATAR_PRESETS } from '../../../src/features/profiles/avatar-presets';

/**
 * 022 头像选择器（spec FR-001/FR-002/FR-010）：
 * - 8 个预置按钮均带中文可读名（HeroUI ToggleButtonGroup 语义为 radiogroup，
 *   单选键呈 role="radio"，选中态 aria-checked=true + data-selected）；
 * - 点选预置 → onChange(`preset:<key>`)；
 * - 上传：本地预检（非图片/超 5MB → role=alert 且不上传）、成功 → onChange(url)；
 * - 清除 → onChange(null)；isSaving 时全部交互禁用。
 */

function noop(): void {
  // 占位
}

describe('022 · AvatarPicker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('渲染全部预置（中文可读名），当前预置呈选中态', () => {
    render(<AvatarPicker value="preset:dog" name="小明" onChange={noop} />);

    for (const preset of AVATAR_PRESETS) {
      expect(screen.getByRole('radio', { name: `${preset.label}头像` })).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: '小狗头像' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '猫咪头像' })).not.toBeChecked();
  });

  it('点选预置 → 产出 preset:<key>', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AvatarPicker value={null} name="小明" onChange={onChange} />);

    await user.click(screen.getByRole('radio', { name: '兔子头像' }));
    expect(onChange).toHaveBeenCalledWith('preset:rabbit');
  });

  it('上传图片成功 → 产出同源 URL（不直接写库）', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const uploadFile = vi.fn().mockResolvedValue('/api/public/media/custom-avatars/u-1.png');
    render(<AvatarPicker value={null} name="小明" onChange={onChange} uploadFile={uploadFile} />);

    const file = new File(['x'], 'me.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('avatar-file-input'), file);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('/api/public/media/custom-avatars/u-1.png');
    });
    expect(uploadFile).toHaveBeenCalledWith(file);
  });

  it('非图片文件 → role=alert 文案，且不发起上传', async () => {
    const onChange = vi.fn();
    const uploadFile = vi.fn();
    render(<AvatarPicker value={null} name="小明" onChange={onChange} uploadFile={uploadFile} />);

    // jsdom 的 File 构造不强制 MIME；accept 属性会过滤下拉框，但用户可绕过，故须本地预检
    // （userEvent 会按 accept 过滤文件，这里直接投递 change 事件验证组件自身的预检）
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    const input = screen.getByTestId('avatar-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    expect(await screen.findByRole('alert')).toHaveTextContent('请选择图片文件');
    expect(uploadFile).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('超过 5MB → role=alert 文案，且不发起上传', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const uploadFile = vi.fn();
    render(<AvatarPicker value={null} name="小明" onChange={onChange} uploadFile={uploadFile} />);

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('avatar-file-input'), big);

    expect(await screen.findByRole('alert')).toHaveTextContent('5MB');
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('上传失败 → role=alert，且不改变当前值', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const uploadFile = vi.fn().mockRejectedValue(new Error('boom'));
    render(<AvatarPicker value="preset:cat" name="小明" onChange={onChange} uploadFile={uploadFile} />);

    const file = new File(['x'], 'me.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('avatar-file-input'), file);

    expect(await screen.findByRole('alert')).toHaveTextContent('头像上传失败');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('已有值时可清除 → onChange(null)；无值时无清除按钮', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<AvatarPicker value="preset:cat" name="小明" onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /清除头像/ }));
    expect(onChange).toHaveBeenCalledWith(null);

    onChange.mockClear();
    rerender(<AvatarPicker value={null} name="小明" onChange={onChange} />);
    expect(screen.queryByRole('button', { name: /清除头像/ })).toBeNull();
  });

  it('isSaving 时禁用上传、清除与预置选择（防重复提交）', () => {
    render(<AvatarPicker value="preset:cat" name="小明" onChange={noop} isSaving />);

    expect(screen.getByTestId('avatar-upload')).toBeDisabled();
    expect(screen.getByRole('button', { name: /清除头像/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '小狗头像' })).toBeDisabled();
  });
});