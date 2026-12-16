/**
 * 表单字段基元(T041;shadcn aria 版:TextField/FieldError 用 RAC 本体,
 * Label/Input 用 components/ui,经 RAC TextField 上下文自动 aria 关联)。
 * 密码/PIN 仅经受控 value 保存在表单组件内存中,组件卸载(步骤切换/取消)
 * 即丢弃;禁止写 localStorage。
 */
import type { ReactNode } from 'react';
import { FieldError, TextField } from 'react-aria-components';
import { cn } from 'cn';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface FormFieldProps {
  name: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  type?: 'text' | 'password';
  isRequired?: boolean;
  isDisabled?: boolean;
  isInvalid?: boolean;
  errorMessage?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  inputMode?: 'text' | 'numeric';
  maxLength?: number;
}

export function FormField(props: FormFieldProps): ReactNode {
  const isRequired = props.isRequired ?? true;
  return (
    <TextField
      className="group flex w-full flex-col gap-1"
      value={props.value}
      onChange={props.onValueChange}
      isRequired={isRequired}
      isDisabled={props.isDisabled}
      isInvalid={props.isInvalid}
      autoComplete="off"
    >
      {/* 必填红星/失效红字/禁用降透明:状态呈现取迁移前视觉基线 */}
      <Label
        className={cn(
          // gap-0:shadcn Label 的 flex gap-2 会把 ::after 星号变成 flex item(间距 8+2px);
          // 归零后仅留 after:ms-0.5 的 2px,与迁移前 inline 星号间距一致
          'gap-0 leading-5',
          isRequired && "after:ms-0.5 after:text-danger after:content-['*']",
          // 原生必填校验的失效态只落在 TextField 根的 data-invalid,不传 props.isInvalid;
          // 经 group 联动补红字,与迁移前 HeroUI label 的 [data-invalid] 联动一致
          'group-data-[invalid=true]:text-danger',
          props.isInvalid && 'text-danger',
          props.isDisabled && 'opacity-50',
        )}
      >
        {props.label}
      </Label>
      {/* 认证流程共用填色输入框(参考图:抬升面 + 发丝描边、左右 16);
          高度/圆角沿用共享 Input(py-2 自然高、rounded-field 10px),不另造第二套 auth 视觉;
          hover 需 dark:hover 叠层,否则层叠输给共享 Input 的 dark:bg-surface-secondary(基线悬停为 surface-tertiary);
          基线悬停/失效都不改描边(仅红环),故调用处把共享 Input 的 hover/aria-invalid 描边压回 border-border */}
      <Input
        className="h-auto border-border bg-surface-secondary px-4 py-2 hover:border-border hover:bg-surface-tertiary hover:not-focus:not-focus-visible:border-border aria-invalid:border-border focus:bg-surface-secondary focus-visible:border-border focus-visible:ring-2 focus-visible:ring-focus sm:text-sm dark:hover:border-border dark:hover:bg-surface-tertiary dark:aria-invalid:border-border"
        type={props.type ?? 'text'}
        name={props.name}
        autoComplete={props.autoComplete}
        autoFocus={props.autoFocus}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
      />
      <FieldError className="break-words px-1 text-xs text-danger">{props.errorMessage}</FieldError>
    </TextField>
  );
}

/** 统一错误提示(错误不只靠颜色:文字 + danger 语义 token) */
export function FormError({ message }: { message: string | null }): ReactNode {
  if (message === null || message === '') {
    return null;
  }
  return (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  );
}
