import * as React from "react"
import { cn } from "cn"
import {
  Cell as CellPrimitive,
  Column as ColumnPrimitive,
  Row as RowPrimitive,
  TableBody as TableBodyPrimitive,
  TableFooter as TableFooterPrimitive,
  TableHeader as TableHeaderPrimitive,
  Table as TablePrimitive,
  type CellProps,
  type ColumnProps,
  type RowProps,
  type TableBodyProps,
  type TableFooterProps,
  type TableHeaderProps,
  type TableProps,
} from "react-aria-components"

type TableVariant = "primary" | "secondary"

const TableVariantContext = React.createContext<TableVariant>("primary")

function Table({
  className,
  variant = "primary",
  ...props
}: TableProps & { variant?: TableVariant }) {
  const table = (
    <TablePrimitive
      data-slot="table"
      className={cn(
        "w-full border-separate border-spacing-0 caption-bottom text-sm",
        variant === "primary" ? "overflow-clip" : undefined,
        className
      )}
      {...props}
    />
  )
  return (
    <TableVariantContext.Provider value={variant}>
      {variant === "secondary" ? (
        <div
          data-slot="table-container"
          data-variant="secondary"
          className="relative w-full"
        >
          {table}
        </div>
      ) : (
        <div
          data-slot="table-container"
          data-variant="primary"
          className="relative grid w-full overflow-clip rounded-[calc(var(--radius)*2.5)] bg-surface-secondary px-1 pb-1 [grid-template-columns:minmax(0,1fr)]"
        >
          <div data-slot="table-scroll" className="overflow-x-auto">
            {table}
          </div>
        </div>
      )}
    </TableVariantContext.Provider>
  )
}

function TableHeader<T>({ className, ...props }: TableHeaderProps<T>) {
  const variant = React.useContext(TableVariantContext)
  return (
    <TableHeaderPrimitive
      data-slot="table-header"
      className={cn(
        variant === "primary"
          ? "border-b border-separator/50 bg-surface-secondary"
          : "border-b-0 bg-transparent",
        className
      )}
      {...props}
    />
  )
}

function TableBody<T>({ className, ...props }: TableBodyProps<T>) {
  const variant = React.useContext(TableVariantContext)
  return (
    <TableBodyPrimitive
      data-slot="table-body"
      className={cn(
        "data-empty:h-24 data-empty:text-center [&_tr:last-child]:border-0",
        variant === "primary"
          ? "[&>tr:first-child>td:first-child]:rounded-ss-2xl [&>tr:first-child>td:last-child]:rounded-se-2xl [&>tr:last-child>td:first-child]:rounded-es-2xl [&>tr:last-child>td:last-child]:rounded-ee-2xl"
          : undefined,
        className
      )}
      {...props}
    />
  )
}

function TableFooter<T>({ className, ...props }: TableFooterProps<T>) {
  return (
    <TableFooterPrimitive
      data-slot="table-footer"
      className={cn(
        "border-t bg-surface-secondary/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow<T>({ className, ...props }: RowProps<T>) {
  const variant = React.useContext(TableVariantContext)
  return (
    <RowPrimitive
      data-slot="table-row"
      className={cn(
        "group/table-row border-b border-separator/50 transition-colors last:border-b-0",
        variant === "primary"
          ? "has-aria-expanded:bg-surface-secondary/50"
          : "hover:bg-default/50",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: ColumnProps) {
  const variant = React.useContext(TableVariantContext)
  return (
    <ColumnPrimitive
      data-slot="table-head"
      className={cn(
        "relative px-4 py-2.5 text-left align-middle text-xs font-medium text-muted after:pointer-events-none after:absolute after:end-0 after:top-1/2 after:h-4 after:w-px after:-translate-y-1/2 after:rounded-sm after:bg-separator after:content-[''] last:after:hidden [&:has([data-slot=checkbox])]:pr-0 [&:has([role=checkbox])]:pr-0",
        variant === "secondary"
          ? "bg-surface-secondary first:rounded-s-2xl last:rounded-e-2xl"
          : undefined,
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: CellProps) {
  const variant = React.useContext(TableVariantContext)
  return (
    <CellPrimitive
      data-slot="table-cell"
      className={cn(
        "h-full border-b border-foreground/10 px-4 py-3 align-middle text-sm [&:has([data-slot=checkbox])]:pr-0 [&:has([role=checkbox])]:pr-0",
        variant === "primary"
          ? "bg-surface group-hover/table-row:bg-surface/40 group-data-[selected=true]/table-row:bg-surface/10"
          : "bg-transparent group-hover/table-row:bg-default/50 group-data-[selected=true]/table-row:bg-default/50",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"figcaption">) {
  return (
    <figcaption
      data-slot="table-caption"
      className={cn(
        "mt-4 text-center text-sm text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
