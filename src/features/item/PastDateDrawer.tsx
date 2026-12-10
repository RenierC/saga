import { useState } from 'react'
import { useMutation } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { Chip } from '@/components/saga/Chip'
import { Drawer, DrawerField } from '@/components/saga/Drawer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { categoryOf, type Category } from '@/lib/categories'
import { errorText } from '@/lib/utils'

type Milestone = 'started' | 'finished'
type Known = 'day' | 'month' | 'year'

const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Date(2000, month, 1).toLocaleDateString(undefined, { month: 'short' }),
)

/** 'YYYY-MM-DD' in the browser's time zone (what a date input holds). */
const localKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** The drawer starts on today, known to the day. */
function initial(): { known: Known; day: string; month: number; year: string } {
  const date = new Date()
  return {
    known: 'day',
    day: localKey(date),
    month: date.getMonth() + 1,
    year: String(date.getFullYear()),
  }
}

/** "Log a past date": a start or a finish, known to the day, the month or only the year. */
export function PastDateDrawer({
  item,
  onClose,
}: {
  item: { _id: Id<'items'>; category: Category }
  onClose: () => void
}) {
  const logDate = useMutation(api.progress.logDate)
  const finishedWord = categoryOf(item.category).completion.done
  const [milestone, setMilestone] = useState<Milestone>('finished')
  const [{ known, day, month, year }, setDate] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<ReturnType<typeof initial>>) => setDate((current) => ({ ...current, ...change }))
  const today = localKey(new Date())

  const on =
    known === 'day' ? day : known === 'month' ? `${year.trim()}-${String(month).padStart(2, '0')}` : year.trim()

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await logDate({ id: item._id, milestone, on })
      onClose()
    } catch (cause) {
      setError(errorText(cause, 'Check the date and try again.'))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <>
      <Button type="button" variant="secondary" disabled={busy} onClick={onClose} className="max-md:h-touch">
        Cancel
      </Button>
      <Button type="button" disabled={busy || !on} onClick={() => void save()} className="max-md:h-touch">
        Log
      </Button>
    </>
  )
  const yearField = (
    <DrawerField id="past-year" label="Year">
      <Input
        id="past-year"
        className="max-md:h-touch"
        inputMode="numeric"
        maxLength={4}
        value={year}
        onChange={(event) => set({ year: event.target.value.replace(/\D/g, '') })}
      />
    </DrawerField>
  )
  return (
    <Drawer title="Log a past date" onClose={onClose} busy={busy} footer={footer}>
      <div className="flex flex-col gap-1.5">
        <span id="past-what" className="t-label">
          What
        </span>
        <div role="radiogroup" aria-labelledby="past-what" className="flex gap-1.5 py-1.5">
          {(['started', 'finished'] as const).map((value) => (
            <Chip key={value} role="radio" selected={milestone === value} onClick={() => setMilestone(value)}>
              {value === 'started' ? 'Started' : finishedWord}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="past-known" className="t-label">
          Known to the
        </span>
        <div role="radiogroup" aria-labelledby="past-known" className="flex gap-1.5 py-1.5">
          {(['day', 'month', 'year'] as const).map((value) => (
            <Chip key={value} role="radio" selected={known === value} onClick={() => set({ known: value })}>
              {value === 'day' ? 'Day' : value === 'month' ? 'Month' : 'Year'}
            </Chip>
          ))}
        </div>
      </div>
      {known === 'day' ? (
        <DrawerField id="past-day" label="Date">
          <Input
            id="past-day"
            type="date"
            className="max-md:h-touch"
            max={today}
            min="1900-01-01"
            value={day}
            onChange={(event) => set({ day: event.target.value })}
          />
        </DrawerField>
      ) : (
        <>
          {yearField}
          {known === 'month' && (
            <div className="flex flex-col gap-1.5">
              <span id="past-month" className="t-label">
                Month
              </span>
              <div role="radiogroup" aria-labelledby="past-month" className="grid grid-cols-4 gap-x-1.5 gap-y-3 py-1.5">
                {MONTHS.map((name, index) => (
                  <Chip
                    key={name}
                    role="radio"
                    selected={month === index + 1}
                    onClick={() => set({ month: index + 1 })}
                    className="justify-center"
                  >
                    {name}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="t-body text-destructive">
          {error}
        </p>
      )}
    </Drawer>
  )
}
