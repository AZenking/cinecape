import {
  Disclosure as DisclosurePrimitive,
  DisclosurePanel as DisclosurePanelPrimitive,
  Button as DisclosureTriggerPrimitive,
  Heading,
  type ButtonProps,
  type DisclosurePanelProps,
  type DisclosureProps,
} from 'react-aria-components';
import type * as React from 'react';
import { cn } from 'cn';

/**
 * Disclosure —— 基于 RAC Disclosure(等价于 shadcn collapsible)。
 * 复合 API:Disclosure.Heading/Trigger/Indicator/Content。
 * 键盘行为(Enter/Space 展开、aria-expanded)为 RAC 原生。
 */
function DisclosureRoot({ className, ...props }: DisclosureProps) {
  return (
    <DisclosurePrimitive
      data-slot="disclosure"
      className={cn('group/disclosure flex flex-col', className)}
      {...props}
    />
  );
}

function DisclosureHeading({ className, ...props }: React.ComponentProps<typeof Heading>) {
  return <Heading data-slot="disclosure-heading" className={cn(className)} {...props} />;
}

function DisclosureTrigger({ className, ...props }: ButtonProps) {
  return (
    <DisclosureTriggerPrimitive
      slot="trigger"
      data-slot="disclosure-trigger"
      className={cn('flex cursor-pointer items-center outline-none', className)}
      {...props}
    />
  );
}

/** 展开指示箭头:aria-expanded 时旋转 180°。 */
function DisclosureIndicator({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="disclosure-indicator"
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center [&_svg:not([class*="size-"])]:size-4', className)}
      {...props}
    >
      <svg
        aria-hidden="true"
        data-icon
        fill="none"
        height="16"
        width="16"
        viewBox="0 0 16 16"
        xmlns="http://www.w3.org/2000/svg"
        className="size-4 transition-transform group-data-[expanded=true]/disclosure:rotate-180"
      >
        <path
          clipRule="evenodd"
          fillRule="evenodd"
          fill="currentColor"
          d="M2.97 5.47a.75.75 0 0 1 1.06 0L8 9.44l3.97-3.97a.75.75 0 1 1 1.06 1.06l-4.5 4.5a.75.75 0 0 1-1.06 0l-4.5-4.5a.75.75 0 0 1 0-1.06"
        />
      </svg>
    </span>
  );
}

function DisclosureContent({ className, ...props }: DisclosurePanelProps) {
  return (
    <DisclosurePanelPrimitive
      data-slot="disclosure-content"
      className={cn('overflow-hidden', className)}
      {...props}
    />
  );
}

const Disclosure = Object.assign(DisclosureRoot, {
  Heading: DisclosureHeading,
  Trigger: DisclosureTrigger,
  Indicator: DisclosureIndicator,
  Content: DisclosureContent,
});

export {
  Disclosure,
  DisclosureRoot,
  DisclosureHeading,
  DisclosureTrigger,
  DisclosureIndicator,
  DisclosureContent,
};