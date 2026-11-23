import { useState } from 'react'
import { Check, Circle, CircleSlash, Pause, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { STATUS_OPTIONS } from '@/lib/categories'

// Only the actionable statuses (excludes the "All" empty value)
const STATUS_CHOICES = STATUS_OPTIONS.filter(o => o.value !== '')

function StatusIcon({ status }: { status: string }) {
  const props = { size: 13, 'aria-hidden': true as const }
  switch (status) {
    case 'watchlist': return <Circle {...props} />
    case 'in_progress': return <Circle {...props} fill="currentColor" />
    case 'completed': return <Check {...props} />
    case 'paused': return <Pause {...props} />
    case 'dropped': return <CircleSlash {...props} />
    default: return null
  }
}

interface StatusPopoverProps {
  value: string
  onSelect: (status: string) => void
  announceSelection?: boolean
}

export function StatusPopover({ value, onSelect, announceSelection = true }: StatusPopoverProps) {
  const [open, setOpen] = useState(false)

  const handleSelect = (status: string) => {
    onSelect(status)
    setOpen(false)
    if (announceSelection) toast.success('Status updated')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          data-status={value || 'unset'}
          className="cmd-status-popover-trigger"
        >
          <StatusIcon status={value} />
          <span className="capitalize leading-none">
            {STATUS_OPTIONS.find(o => o.value === value)?.label ?? value}
          </span>
          <ChevronDown
            className="cmd-status-popover-chevron"
            size={12}
            strokeWidth={3}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-auto p-1.5">
        <div className="flex flex-col gap-1">
          {STATUS_CHOICES.map(o => {
            const isActive = value === o.value
            return (
              <button
                key={o.value}
                data-status={o.value}
                onClick={() => handleSelect(o.value)}
                data-active={isActive}
                className="cmd-status-popover-option"
              >
                <StatusIcon status={o.value} />
                {o.label}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
