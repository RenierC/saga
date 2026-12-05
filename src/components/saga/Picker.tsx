import { useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useIsPhone } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { Drawer, sheetRow } from './Drawer'

export type PickerOption<T extends string> = { value: T; label: string; count?: number }

/** The outlined control that opens a picker; `active` marks a non-default choice. */
export const pickerControl =
  't-body flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-foreground transition-colors duration-fast hover:border-selected-border hover:bg-hover max-md:h-touch'

/** One way to choose from a list: a Radix menu on desktop, the shared Drawer as a bottom sheet on phones. */
export function Picker<T extends string>({
  label,
  buttonLabel = label,
  icon,
  value,
  options,
  onChange,
  active = false,
  className,
}: {
  /** The sheet's title and the control's accessible name. */
  label: string
  /** What the control shows; defaults to the label. */
  buttonLabel?: ReactNode
  icon?: ReactNode
  value: T
  options: readonly PickerOption<T>[]
  onChange: (value: T) => void
  active?: boolean
  /** Extra classes for the control (the palette's added rows colour it by status). */
  className?: string
}) {
  const phone = useIsPhone()
  const [open, setOpen] = useState(false)
  const trigger = (
    <button
      type="button"
      aria-label={typeof buttonLabel === 'string' ? `${label}: ${buttonLabel}` : label}
      className={cn(pickerControl, active && 'border-selected-border bg-selected', className)}
      onClick={phone ? () => setOpen(true) : undefined}
    >
      {icon}
      {buttonLabel}
      <ChevronDown size={13} aria-hidden="true" className="text-muted-foreground" />
    </button>
  )
  if (phone)
    return (
      <>
        {trigger}
        <Drawer open={open} title={label} onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-1">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={option.value === value}
                className={sheetRow(option.value === value)}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                {option.label}
                <span className="flex items-center gap-2">
                  {option.count !== undefined && <span className="t-value text-muted-foreground">{option.count}</span>}
                  {option.value === value ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
                </span>
              </button>
            ))}
          </div>
        </Drawer>
      </>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
              {option.count !== undefined && (
                <span className="t-value ml-auto pl-4 text-muted-foreground">{option.count}</span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
