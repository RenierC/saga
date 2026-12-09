import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addDays, localDate, localKey, periodLabel, periodStart, shiftPeriod, type PeriodMode } from './period'

const step =
  'grid size-8 place-items-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-hover hover:text-foreground max-md:size-touch'
const cell = (selected: boolean, dim = false) =>
  cn(
    't-value rounded-md py-2 transition-colors duration-fast hover:bg-hover max-md:min-h-touch',
    dim && 'text-muted-foreground',
    selected && 'bg-selected text-foreground ring-1 ring-selected-border',
  )

export function PeriodPicker({
  mode,
  dateKey,
  onChange,
}: {
  mode: PeriodMode
  dateKey: string
  onChange: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => localDate(dateKey))
  const [yearGrid, setYearGrid] = useState(false)
  if (mode === 'all') return null
  const selected = periodStart(mode, localDate(dateKey))
  const yearBase = Math.floor(draft.getFullYear() / 12) * 12
  const firstDay = new Date(draft.getFullYear(), draft.getMonth(), 1)
  const calendarStart = periodStart('week', firstDay)
  const commit = (date: Date) => {
    onChange(localKey(periodStart(mode, date)))
    setOpen(false)
  }
  const browse = (amount: number) =>
    setDraft((current) =>
      yearGrid || mode === 'year'
        ? new Date(current.getFullYear() + amount * 12, current.getMonth(), 1)
        : new Date(
            current.getFullYear() + (mode === 'month' ? amount : 0),
            current.getMonth() + (mode === 'week' ? amount : 0),
            1,
          ),
    )
  return (
    <div className="flex items-center rounded-md border border-border bg-surface">
      <button
        type="button"
        className={step}
        aria-label="Previous period"
        onClick={() => onChange(localKey(shiftPeriod(mode, selected, -1)))}
      >
        <ChevronLeft size={16} />
      </button>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setDraft(localDate(dateKey))
            setYearGrid(false)
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="t-body flex h-8 items-center gap-1.5 border-x border-border px-3 hover:bg-hover max-md:h-touch"
            aria-label={`Choose ${mode}: ${periodLabel(mode, dateKey)}`}
          >
            <CalendarDays size={14} aria-hidden="true" className="text-muted-foreground" />
            {periodLabel(mode, dateKey)}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          collisionPadding={12}
          className="w-[min(20rem,calc(100vw-1.5rem))] p-3"
          aria-label={`Choose ${mode}`}
        >
          <div className="t-body mb-2 flex items-center justify-between">
            <button type="button" className={step} aria-label="Previous calendar page" onClick={() => browse(-1)}>
              <ChevronLeft size={16} />
            </button>
            {mode === 'week' && !yearGrid ? (
              <button
                type="button"
                className="rounded-md px-2 py-1 hover:bg-hover"
                onClick={() => setYearGrid(true)}
                aria-label="Choose calendar year"
              >
                {draft.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </button>
            ) : mode === 'month' && !yearGrid ? (
              <button
                type="button"
                className="rounded-md px-2 py-1 hover:bg-hover"
                onClick={() => setYearGrid(true)}
                aria-label="Choose calendar year"
              >
                {draft.getFullYear()}
              </button>
            ) : (
              <span>
                {yearBase}–{yearBase + 11}
              </span>
            )}
            <button type="button" className={step} aria-label="Next calendar page" onClick={() => browse(1)}>
              <ChevronRight size={16} />
            </button>
          </div>
          {yearGrid || mode === 'year' ? (
            <div className="grid grid-cols-3 gap-1 text-center">
              {Array.from({ length: 12 }, (_, i) => yearBase + i).map((year) => (
                <button
                  type="button"
                  className={cell(selected.getFullYear() === year)}
                  key={year}
                  aria-pressed={selected.getFullYear() === year}
                  onClick={() =>
                    mode === 'year'
                      ? commit(new Date(year, 0, 1))
                      : (setDraft(new Date(year, draft.getMonth(), 1)), setYearGrid(false))
                  }
                >
                  {year}
                </button>
              ))}
            </div>
          ) : mode === 'month' ? (
            <div className="grid grid-cols-3 gap-1 text-center">
              {Array.from({ length: 12 }, (_, month) => (
                <button
                  type="button"
                  className={cell(selected.getFullYear() === draft.getFullYear() && selected.getMonth() === month)}
                  key={month}
                  aria-pressed={selected.getFullYear() === draft.getFullYear() && selected.getMonth() === month}
                  onClick={() => commit(new Date(draft.getFullYear(), month, 1))}
                >
                  {new Date(2020, month, 1).toLocaleDateString(undefined, { month: 'short' })}
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-1 text-center">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => (
                <span key={i} aria-hidden="true" className="t-label py-2">
                  {day}
                </span>
              ))}
              {Array.from({ length: 42 }, (_, i) => {
                const day = addDays(calendarStart, i)
                return (
                  <button
                    type="button"
                    key={i}
                    className={cell(
                      localKey(periodStart('week', day)) === localKey(selected),
                      day.getMonth() !== draft.getMonth(),
                    )}
                    aria-label={`Week of ${periodLabel('week', localKey(day))}, select ${day.toLocaleDateString()}`}
                    aria-pressed={localKey(periodStart('week', day)) === localKey(selected)}
                    onClick={() => commit(day)}
                  >
                    {day.getDate()}
                  </button>
                )
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>
      <button
        type="button"
        className={step}
        aria-label="Next period"
        onClick={() => onChange(localKey(shiftPeriod(mode, selected, 1)))}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
