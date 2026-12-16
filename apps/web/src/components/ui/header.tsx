import { Header as HeaderPrimitive, type HeaderProps } from 'react-aria-components';
import { cn } from 'cn';

/**
 * Header —— 基于 RAC Header(渲染 <header>,在 ListBox.Section 内作组头);
 * shadcn 无对应物,样式取迁移前视觉基线(HeroUI header.css)。
 */
function Header({ className, ...props }: HeaderProps) {
  return (
    <HeaderPrimitive
      data-slot="header"
      className={cn('w-full px-2 pt-1.5 pb-1 text-start text-xs font-medium text-muted', className)}
      {...props}
    />
  );
}

export { Header };