import { useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import './progress.css'

export const PLATFORMS = [
  'PC',
  'PlayStation',
  'Xbox',
  'Nintendo Switch',
  'Game Boy',
  'Game Boy Color',
  'Game Boy Advance',
  'Steam Deck',
]

/** Games: total hours played and the platform last played on. */
export function PlayLog({
  id,
  playtimeMinutes,
  playedOn,
}: {
  id: Id<'items'>
  playtimeMinutes?: number
  playedOn?: string
}) {
  const logPlay = useMutation(api.progress.logPlay)
  const [hours, setHours] = useState(playtimeMinutes === undefined ? '' : String(playtimeMinutes / 60))
  const [platform, setPlatform] = useState(playedOn ?? '')
  const [error, setError] = useState('')
  const save = async (nextHours: string, nextPlatform: string) => {
    const value = nextHours.trim() ? Number(nextHours) : null
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      setError('Enter hours as a number of zero or more.')
      return
    }
    setError('')
    try {
      await logPlay({
        id,
        playtimeMinutes: value === null ? null : Math.round(value * 60),
        playedOn: nextPlatform.trim() || null,
      })
    } catch {
      toast.error('Could not save the play log')
    }
  }
  return (
    <div className="play-log space-y-2" aria-label="Play log">
      <div className="flex flex-wrap items-center gap-2">
        <label className="field-label" htmlFor="play-hours">
          Hours played
        </label>
        <input
          id="play-hours"
          inputMode="decimal"
          className="w-24 rounded border border-border bg-background p-1.5"
          value={hours}
          aria-invalid={Boolean(error)}
          onChange={(event) => {
            setHours(event.target.value)
            setError('')
          }}
          onBlur={() => void save(hours, platform)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="field-label" htmlFor="play-platform">
          Played on
        </label>
        <input
          id="play-platform"
          list="play-platforms"
          className="w-56 rounded border border-border bg-background p-1.5"
          value={platform}
          onChange={(event) => setPlatform(event.target.value)}
          onBlur={() => void save(hours, platform)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <datalist id="play-platforms">
          {PLATFORMS.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
