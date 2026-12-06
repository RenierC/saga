import { useEffect, useState } from 'react'
import { Check, ChevronDown, Circle, CircleSlash, Pause } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { CategoryKey } from '@/lib/categories'
import { STATUSES, STATUS_UI, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import { isTyping } from '@/lib/palette'
import { fieldWell } from './field'
import { Kbd, ShortcutTooltip } from './ShortcutTooltip'

const ICONS = {
  queued: Circle,
  active: Circle,
  paused: Pause,
  completed: Check,
  dropped: CircleSlash,
} satisfies Record<Status, unknown>

function StatusIcon({ status }: { status: Status }) {
  const Icon = ICONS[status]
  return <Icon size={13} aria-hidden="true" fill={status === 'active' ? 'currentColor' : 'none'} />
}

/** The item's status in a field well, the word in its color, opening the list of statuses (the desktop item page's
 * state list; phones use a sheet). */
export function StatusPicker({
  value,
  category,
  onSelect,
}: {
  value: Status
  category: CategoryKey
  onSelect: (status: Status) => void
}) {
  const [open, setOpen] = useState(false)
  // `s` opens the list, unless you're typing or something else (a drawer, the palette) is open.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 's' || event.defaultPrevented || isTyping(event)) return
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <ShortcutTooltip label="Status" shortcut={<Kbd>S</Kbd>}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-status={value}
            aria-label={`Status: ${statusWord(value, category)}`}
            aria-keyshortcuts="s"
            className={cn(
              fieldWell,
              'group gap-1.5 px-2.5 t-label transition-colors hover:border-selected-border hover:bg-hover',
              STATUS_UI[value].text,
            )}
          >
            <StatusIcon status={value} />
            <span className="flex-1 text-left">{statusWord(value, category)}</span>
            <ChevronDown
              size={12}
              strokeWidth={3}
              className="text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
            />
          </button>
        </PopoverTrigger>
      </ShortcutTooltip>
      <PopoverContent align="start" sideOffset={6} className="w-auto p-1.5">
        <div className="flex flex-col gap-1">
          {STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              data-status={status}
              data-active={status === value}
              onClick={() => {
                onSelect(status)
                setOpen(false)
              }}
              className={cn(
                'inline-flex h-7 items-center gap-2 rounded-lg border border-transparent px-2.5 text-left t-body leading-none transition-colors',
                STATUS_UI[status].text,
                'hover:border-current/35 hover:bg-current/12 data-[active=true]:border-current/35 data-[active=true]:bg-current/12',
              )}
            >
              <StatusIcon status={status} />
              {statusWord(status, category)}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
