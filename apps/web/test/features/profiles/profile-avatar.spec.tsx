import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProfileAvatar, profileAvatarColor } from '../../../src/features/profiles/profile-avatar';

/**
 * 022 · ProfileAvatar 三态渲染（spec FR-005 / US3）：
 * - 预置 `preset:<key>` → 图标（无图片节点）；
 * - 图片（同源/外部）→ 渲染 img 且 src 原样，加载完成后首字层淡出；
 * - null / 未知预置键 → 姓名首字；
 * - 图片加载失败 → 卸载 img，回落首字（不出现破图）；
 * - 装饰性：容器 aria-hidden（可读名由相邻文本承担）。
 */

describe('022 · ProfileAvatar', () => {
  it('预置 → 图标态，不渲染 img', () => {
    const { container } = render(<ProfileAvatar avatar="preset:cat" name="小明" />);

    expect(screen.getByTestId('profile-avatar')).toHaveAttribute('data-avatar-kind', 'preset');
    expect(screen.queryByTestId('profile-avatar-image')).toBeNull();
    expect(container.querySelector('svg.lucide-cat')).not.toBeNull();
  });

  it('未知预置键 → 回退首字（不渲染图标/图片）', () => {
    render(<ProfileAvatar avatar="preset:not-exist" name="小红" />);

    expect(screen.getByTestId('profile-avatar')).toHaveAttribute('data-avatar-kind', 'initial');
    expect(screen.getByTestId('profile-avatar')).toHaveTextContent('小');
  });

  it('图片态 → img src 原样（同源上传路径与外部 URL 同一路径）', () => {
    const { rerender } = render(
      <ProfileAvatar avatar="/api/public/media/custom-avatars/u-1.png" name="小明" />,
    );
    expect(screen.getByTestId('profile-avatar-image')).toHaveAttribute(
      'src',
      '/api/public/media/custom-avatars/u-1.png',
    );

    rerender(<ProfileAvatar avatar="https://example.test/a.png" name="小明" />);
    expect(screen.getByTestId('profile-avatar-image')).toHaveAttribute('src', 'https://example.test/a.png');
  });

  it('加载成功 → 首字层淡出（opacity-0），img 淡入', () => {
    render(<ProfileAvatar avatar="/api/public/media/custom-avatars/u-1.png" name="小明" />);
    const img = screen.getByTestId('profile-avatar-image');
    expect(img.className).toContain('opacity-0');

    fireEvent.load(img);
    expect(img.className).toContain('opacity-100');
  });

  it('加载失败 → 卸载 img，回落首字（无破图）', () => {
    render(<ProfileAvatar avatar="/api/public/media/custom-avatars/gone.png" name="小明" />);
    fireEvent.error(screen.getByTestId('profile-avatar-image'));

    expect(screen.queryByTestId('profile-avatar-image')).toBeNull();
    expect(screen.getByTestId('profile-avatar')).toHaveTextContent('小');
  });

  it('空值与缺省值 → 首字；容器 aria-hidden（装饰性，可读名由相邻文本承担）', () => {
    const { rerender } = render(<ProfileAvatar avatar={null} name="阿强" />);
    expect(screen.getByTestId('profile-avatar')).toHaveTextContent('阿');
    expect(screen.getByTestId('profile-avatar')).toHaveAttribute('aria-hidden', 'true');

    rerender(<ProfileAvatar avatar={undefined} name="阿强" />);
    expect(screen.getByTestId('profile-avatar')).toHaveTextContent('阿');
  });

  it('角色色：主管理员 accent / 儿童 warning / 其他 default', () => {
    expect(profileAvatarColor({ isMain: true, type: 'adult' })).toBe('accent');
    expect(profileAvatarColor({ isMain: false, type: 'child' })).toBe('warning');
    expect(profileAvatarColor({ isMain: false, type: 'adult' })).toBe('default');
  });
});