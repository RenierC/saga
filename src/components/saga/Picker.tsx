import { useState, type ComponentProps, type PointerEvent, type ReactElement, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Slot } from 'radix-ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useShortcut } from '@/lib/shortcuts'
import { useIsPhone } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { controlHover, controlSelected, outlinedControl } from './Chip'
import { Drawer } from './Drawer'
import { Kbd, ShortcutTooltip } from './ShortcutTooltip'

export type PickerOption<T extends string> = {
  value: T
  label: string
  count?: number
  /** A mark before the label: a status dot or icon. */
  icon?: ReactNode
  /** The row's own colour, from the theme tokens: a status, or `text-destructive`. */
  tone?: string
  /** Set apart at the end, below a rule: Delete, Clear. */
  apart?: boolean
  /** In the desktop menu, the row is drawn in its tone: hover, keyboard highlight and the current row take a border
   * and fill of the tone's own colour, and the current row needs no check (a status). */
  tinted?: boolean
}

/** Searching past the short list: a last row opens a field over `options`; Enter takes the top match, or with `free`
 * keeps what you typed. */
export type PickerSearch<T extends string> = {
  /** The row that opens the field ("Another platform"). */
  prompt: string
  /** The field's label and placeholder. */
  label: string
  options: readonly PickerOption<T>[]
  free?: (text: string) => T
}

/** The outlined control that opens a picker or a sheet, in full foreground; add `controlSelected` for a non-default
 * choice. */
export const pickerControl = cn(outlinedControl, 'flex border-border bg-surface text-foreground', controlHover)

/** The usual control for a `Picker`'s `trigger`: outlined, an optional icon, what it shows (`value` unless
 * `children` say more) and a chevron. Named "Label: value" like every picker control; `active` marks a
 * non-default choice. */
export function PickerButton({
  label,
  value,
  icon,
  active = false,
  className,
  children,
  ...button
}: {
  label: string
  value: string
  icon?: ReactNode
  active?: boolean
} & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={`${label}: ${value}`}
      className={cn(pickerControl, active && controlSelected, className)}
      {...button}
    >
      {icon}
      {children ?? value}
      <ChevronDown size={13} aria-hidden="true" className="text-muted-foreground" />
    </button>
  )
}

/** How a choice row fills under the pointer: in a sheet on hover; in a menu also under the keyboard's highlight
 * (`focus:`, which overrides the menu item's own accent). */
const ROW_FILL = {
  sheet: 'hover:bg-hover',
  menu: 'hover:bg-hover focus:bg-hover',
} as const

/** A tinted menu row (a status): the item is a bare `group`, and its inner row carries the tone, so the menu item's
 * own focus colours never replace it. Hover, highlight and the current row take the tone's border and fill. */
const TINTED_ITEM = 'group cursor-pointer p-0 focus:bg-transparent'
const TINTED_ROW =
  't-body inline-flex h-7 w-full items-center gap-2 rounded-lg border border-transparent px-2.5 leading-none transition-colors duration-fast group-hover:border-current/35 group-hover:bg-current/12 group-focus:border-current/35 group-focus:bg-current/12 group-data-[state=checked]:border-current/35 group-data-[state=checked]:bg-current/12'

/** A choice in a sheet: a 44 px row on phones, the chosen one filled. */
export const sheetRow = (selected: boolean) =>
  cn(
    't-body flex h-touch w-full items-center justify-between rounded-md px-3 text-left transition-colors duration-fast',
    selected ? 'bg-selected text-foreground' : cn('text-foreground/70 hover:text-foreground', ROW_FILL.sheet),
  )

/** One way to choose from a list: a Radix menu by the control on desktop, the shared Drawer as a bottom sheet titled
 * `label` on phones. It owns opening, the keyboard (arrows and type-ahead in the menu, Tab in the sheet), dismissal
 * (Escape, outside, Android Back) and focus returning to the control. Choosing the current value changes nothing.
 * Without a `value` it is a list of actions: nothing is marked. */
export function Picker<T extends string>({
  label,
  value,
  options,
  onChange,
  trigger,
  align = 'end',
  shortcut,
  search,
}: {
  /** The sheet's title and the shortcut tooltip's name. */
  label: string
  value?: T
  options: readonly PickerOption<T>[]
  onChange: (value: T) => void
  /** The control that opens it, named "Label: value" (or by what it does, for actions): a `PickerButton`, or a
   * control drawn for its place (a status field, the ⋯ button). */
  trigger: ReactElement
  /** Which edge of the control the desktop menu lines up with. */
  align?: 'start' | 'end'
  /** A key that opens it from anywhere (under the rule in `lib/shortcuts.ts`), named in a hover tooltip. */
  shortcut?: string
  search?: PickerSearch<T>
}) {
  const phone = useIsPhone()
  const [open, setOpen] = useState(false)
  // null: the short list; a string: the search field and what's typed in it.
  const [query, setQuery] = useState<string | null>(null)
  const show = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery(null)
  }
  useShortcut({ key: shortcut ?? '' }, () => {
    if (shortcut) show(true)
  })
  const choose = (next: T) => {
    show(false)
    if (next !== value) onChange(next)
  }

  const named = (button: ReactElement) =>
    shortcut ? (
      <ShortcutTooltip label={label} shortcut={<Kbd>{shortcut.toUpperCase()}</Kbd>}>
        {button}
      </ShortcutTooltip>
    ) : (
      button
    )

  const listed = query === null ? options.filter((option) => !option.apart) : matches(search, query)
  const apart = options.filter((option) => option.apart)
  const searchField = search && query !== null && (
    <input
      autoFocus
      aria-label={search.label}
      placeholder={search.label}
      value={query}
      className="t-body h-touch w-full rounded-md border border-border bg-background px-2 md:h-7"
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        // The menu's type-ahead stays out of the field; Escape still closes.
        if (event.key !== 'Escape') event.stopPropagation()
        const text = query.trim()
        const top = listed[0]
        if (event.key === 'Enter' && text) {
          if (top) choose(top.value)
          else if (search.free) choose(search.free(text))
        }
      }}
    />
  )

  if (phone)
    return (
      <>
        {named(
          <Slot.Root data-state={open ? 'open' : 'closed'} aria-keyshortcuts={shortcut} onClick={() => show(true)}>
            {trigger}
          </Slot.Root>,
        )}
        <Drawer open={open} title={label} onClose={() => show(false)}>
          {searchField}
          <PickerRows options={listed} value={value} onChange={choose} />
          {search && query === null && (
            <button type="button" className={cn(sheetRow(false), 'text-muted-foreground')} onClick={() => setQuery('')}>
              {search.prompt}
            </button>
          )}
          {apart.length > 0 && (
            <div className="border-t border-border pt-3">
              <PickerRows options={apart} onChange={choose} />
            </div>
          )}
        </Drawer>
      </>
    )

  const row = ({ tone }: Pick<PickerOption<T>, 'tone'> = {}) =>
    cn('t-body cursor-pointer gap-2 rounded-md px-2.5 py-1.5', ROW_FILL.menu, tone)
  const rowContent = (option: PickerOption<T>) => (
    <>
      {option.icon}
      {option.label}
      {option.count !== undefined && <span className="t-value ml-auto pl-4 text-muted-foreground">{option.count}</span>}
    </>
  )
  // While searching, the pointer doesn't take focus from the field.
  const keepSearchFocus = query !== null ? (event: PointerEvent<HTMLDivElement>) => event.preventDefault() : undefined
  const item = (option: PickerOption<T>) => (
    <DropdownMenuItem
      key={option.value}
      className={row(option)}
      onSelect={() => choose(option.value)}
      onPointerMove={keepSearchFocus}
    >
      {rowContent(option)}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu open={open} onOpenChange={show}>
      {named(
        <DropdownMenuTrigger asChild aria-keyshortcuts={shortcut}>
          {trigger}
        </DropdownMenuTrigger>,
      )}
      <DropdownMenuContent align={align} sideOffset={6} className="max-h-80 min-w-48 overflow-y-auto p-1.5">
        {searchField && <div className="w-56 pb-1">{searchField}</div>}
        {value === undefined ? (
          listed.map(item)
        ) : (
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => choose(next as T)}
            className={cn(listed.some((option) => option.tinted) && 'flex flex-col gap-1')}
          >
            {listed.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                indicator={!option.tinted}
                className={option.tinted ? TINTED_ITEM : cn(row(option), 'pl-8')}
                onPointerMove={keepSearchFocus}
              >
                {option.tinted ? (
                  <span className={cn(TINTED_ROW, option.tone)}>{rowContent(option)}</span>
                ) : (
                  rowContent(option)
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
        {search && query === null && (
          <DropdownMenuItem
            className={row({ tone: 'text-muted-foreground' })}
            onSelect={(event) => {
              event.preventDefault()
              setQuery('')
            }}
          >
            {search.prompt}
          </DropdownMenuItem>
        )}
        {apart.length > 0 && (
          <>
            <DropdownMenuSeparator className="-mx-1.5 my-1.5 h-px bg-border" />
            {apart.map(item)}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Every searchable option whose label holds what's typed. */
function matches<T extends string>(search: PickerSearch<T> | undefined, query: string) {
  const text = query.trim().toLowerCase()
  return (search?.options ?? []).filter((option) => option.label.toLowerCase().includes(text))
}

/** The options as 44 px sheet rows, the current one filled and checked: a picker's sheet, or a choice that sits in a
 * sheet of its own (the shelf's sort in Sort & filter). Without a `value`, rows are actions. */
export function PickerRows<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly PickerOption<T>[]
  value?: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === undefined ? undefined : selected}
            className={cn(sheetRow(selected), value === undefined && 'text-foreground', option.tone)}
            onClick={() => onChange(option.value)}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {option.icon}
              <span className="truncate">{option.label}</span>
            </span>
            {value !== undefined && (
              <span className="flex items-center gap-2">
                {option.count !== undefined && <span className="t-value text-muted-foreground">{option.count}</span>}
                {selected ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
