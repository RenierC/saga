import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addDays, localDate, localKey, periodLabel, periodStart, shiftPeriod, type PeriodMode } from './period'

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
    <div className="activity-date-nav">
      <button aria-label="Previous period" onClick={() => onChange(localKey(shiftPeriod(mode, selected, -1)))}>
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
          <button className="activity-date-trigger" aria-label={`Choose ${mode}: ${periodLabel(mode, dateKey)}`}>
            <CalendarDays size={14} />
            {periodLabel(mode, dateKey)}
          </button>
        </PopoverTrigger>
        <PopoverContent align="center" collisionPadding={12} className="activity-picker" aria-label={`Choose ${mode}`}>
          <div className="activity-picker-header">
            <button aria-label="Previous calendar page" onClick={() => browse(-1)}>
              <ChevronLeft size={16} />
            </button>
            {mode === 'week' && !yearGrid ? (
              <button onClick={() => setYearGrid(true)} aria-label="Choose calendar year">
                {draft.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </button>
            ) : mode === 'month' && !yearGrid ? (
              <button onClick={() => setYearGrid(true)} aria-label="Choose calendar year">
                {draft.getFullYear()}
              </button>
            ) : (
              <span>
                {yearBase}–{yearBase + 11}
              </span>
            )}
            <button aria-label="Next calendar page" onClick={() => browse(1)}>
              <ChevronRight size={16} />
            </button>
          </div>
          {yearGrid || mode === 'year' ? (
            <div className="activity-picker-grid months">
              {Array.from({ length: 12 }, (_, i) => yearBase + i).map((year) => (
                <button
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
            <div className="activity-picker-grid months">
              {Array.from({ length: 12 }, (_, month) => (
                <button
                  key={month}
                  aria-pressed={selected.getFullYear() === draft.getFullYear() && selected.getMonth() === month}
                  onClick={() => commit(new Date(draft.getFullYear(), month, 1))}
                >
                  {new Date(2020, month, 1).toLocaleDateString(undefined, { month: 'short' })}
                </button>
              ))}
            </div>
          ) : (
            <div className="activity-picker-grid days">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => (
                <span key={i} aria-hidden="true">
                  {day}
                </span>
              ))}
              {Array.from({ length: 42 }, (_, i) => {
                const day = addDays(calendarStart, i)
                return (
                  <button
                    key={i}
                    className={day.getMonth() !== draft.getMonth() ? 'outside' : ''}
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
      <button aria-label="Next period" onClick={() => onChange(localKey(shiftPeriod(mode, selected, 1)))}>
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
