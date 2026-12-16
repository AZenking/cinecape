import {
  forwardRef,
  useEffect,
  useRef,
  type CSSProperties,
  type ComponentPropsWithoutRef,
} from 'react';
import { cn } from 'cn';

export interface ScrollShadowProps extends ComponentPropsWithoutRef<'div'> {
  /** 滚动方向:horizontal 用 scroll-fade-x,vertical 用 scroll-fade-y。 */
  orientation?: 'horizontal' | 'vertical';
  /** 边缘渐隐长度(px),映射 --scroll-fade-size。 */
  size?: number;
  /** 滚动多少 px 内渐隐完全展开,映射 --scroll-fade-reveal。 */
  offset?: number;
  /** 隐藏原生滚动条(no-scrollbar 工具类)。 */
  hideScrollBar?: boolean;
}

/**
 * ScrollShadow —— 滚动边缘渐隐容器(shadcn 无对应物,自建)。
 * 用 shadcn/tailwind.css 的 scroll-fade-x/y(CSS scroll-driven mask 渐隐)
 * 表达可滚动方向;支持 animation-timeline 的浏览器按滚动位置渐隐,
 * 不支持时回退为两端常显渐隐。ref 指向滚动容器本体。
 *
 * 根节点带 `scroll-shadow` 标记类(position:relative,见 globals.css)与状态属性
 * (data-top/bottom/left/right-scroll、data-top-bottom-scroll/left-right-scroll、
 * data-scroll-shadow-mode="auto"、data-scroll-shadow-size),
 * 阈值:scrollStart > offset / scrollStart + client + offset < scrollSize - 1,
 * 由 scroll 监听 + ResizeObserver + MutationObserver 维护。
 */
const ScrollShadow = forwardRef<HTMLDivElement, ScrollShadowProps>(function ScrollShadow(
  { orientation = 'vertical', size = 40, offset = 0, hideScrollBar = false, className, style, ...props },
  ref,
) {
  const innerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = innerRef.current;
    if (el === null) return;
    const isVertical = orientation === 'vertical';
    const checkOverflow = (): void => {
      const scrollStart = isVertical ? el.scrollTop : Math.abs(el.scrollLeft);
      const scrollSize = isVertical ? el.scrollHeight : el.scrollWidth;
      const clientSize = isVertical ? el.clientHeight : el.clientWidth;
      const hasScrollBefore = scrollStart > offset;
      const hasScrollAfter = scrollStart + clientSize + offset < scrollSize - 1;
      const beforeKey = isVertical ? 'topScroll' : 'leftScroll';
      const afterKey = isVertical ? 'bottomScroll' : 'rightScroll';
      const bothKey = isVertical ? 'topBottomScroll' : 'leftRightScroll';
      if (hasScrollBefore && hasScrollAfter) {
        el.dataset[bothKey] = 'true';
        delete el.dataset[beforeKey];
        delete el.dataset[afterKey];
      } else {
        el.dataset[beforeKey] = String(hasScrollBefore);
        el.dataset[afterKey] = String(hasScrollAfter);
        delete el.dataset[bothKey];
      }
    };
    checkOverflow();
    el.addEventListener('scroll', checkOverflow, { passive: true });
    const resizeObserver = new ResizeObserver(checkOverflow);
    resizeObserver.observe(el);
    // 固定尺寸容器内内容增减不触发 scroll/resize,监听子树变化保持属性新鲜。
    const mutationObserver = new MutationObserver(checkOverflow);
    mutationObserver.observe(el, {
      attributeFilter: ['class', 'style'],
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    return () => {
      el.removeEventListener('scroll', checkOverflow);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [orientation, offset]);

  return (
    <div
      ref={(node) => {
        innerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref !== null) ref.current = node;
      }}
      data-slot="scroll-shadow"
      data-orientation={orientation}
      data-scroll-shadow-mode="auto"
      data-scroll-shadow-size={size}
      className={cn(
        'scroll-shadow overflow-auto',
        orientation === 'horizontal' ? 'scroll-fade-x' : 'scroll-fade-y',
        hideScrollBar && 'no-scrollbar',
        className,
      )}
      style={
        {
          '--scroll-fade-size': `${size}px`,
          '--scroll-fade-reveal': `${offset}px`,
          ...style,
        } as CSSProperties
      }
      {...props}
    />
  );
});

export { ScrollShadow };