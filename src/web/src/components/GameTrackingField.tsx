import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { GameDetails } from '@saga/shared/types/domain'
import { useGameTrackingUpdate } from '@/lib/queryhooks'

const PLAYED_ON_PRESETS = ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch', 'Game Boy', 'Game Boy Color', 'Game Boy Advance', 'Steam Deck']
type GameTrackingValues = Pick<GameDetails, 'playtime' | 'playedOn'>

function hoursText(value: number | null | undefined) {
  return value == null ? '' : String(value)
}

type GameTrackingSave = (input: { itemId: string; playtime?: number | null; playedOn?: string | null }) => Promise<unknown>

export function GameTrackingField({ itemId, details }: { itemId: string; details: GameTrackingValues }) {
  const mutation = useGameTrackingUpdate()
  return <GameTrackingFieldView itemId={itemId} details={details} save={input => mutation.mutateAsync(input)} />
}

export function GameTrackingFieldView({ itemId, details, save }: { itemId: string; details: GameTrackingValues; save: GameTrackingSave }) {
  const [hoursEditing, setHoursEditing] = useState(false)
  const [hoursDraft, setHoursDraft] = useState(() => hoursText(details.playtime))
  const [savedHours, setSavedHours] = useState<number | null>(details.playtime ?? null)
  const [hoursError, setHoursError] = useState('')
  const [playedOn, setPlayedOn] = useState<string | null>(details.playedOn ?? null)
  const [playedOnError, setPlayedOnError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerPlacement, setPickerPlacement] = useState<'above' | 'below'>('below')
  const [pickerAvailableHeight, setPickerAvailableHeight] = useState(384)
  const [filter, setFilter] = useState('')
  const [customDraft, setCustomDraft] = useState('')
  const [custom, setCustom] = useState(false)
  const hoursRef = useRef<HTMLInputElement>(null)
  const pickerButtonRef = useRef<HTMLButtonElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const pickerMenuRef = useRef<HTMLDivElement>(null)
  const pickerInputRef = useRef<HTMLInputElement>(null)
  const activeItemId = useRef(itemId)
  const lastPlaytime = useRef<number | null>(details.playtime ?? null)
  const lastPlayedOn = useRef<string | null>(details.playedOn ?? null)
  const pendingPlaytime = useRef<number | null | undefined>(undefined)
  const pendingPlayedOn = useRef<string | null | undefined>(undefined)
  const identityGeneration = useRef(0)
  const hoursGeneration = useRef(0)
  const playedOnGeneration = useRef(0)
  const hoursSaveInFlight = useRef(false)
  const skipHoursBlur = useRef(false)

  useEffect(() => {
    if (activeItemId.current !== itemId) {
      activeItemId.current = itemId
      identityGeneration.current += 1
      hoursGeneration.current += 1
      playedOnGeneration.current += 1
      hoursSaveInFlight.current = false
      skipHoursBlur.current = true
      lastPlaytime.current = details.playtime ?? null
      lastPlayedOn.current = details.playedOn ?? null
      pendingPlaytime.current = undefined
      pendingPlayedOn.current = undefined
      setHoursEditing(false)
      setHoursDraft(hoursText(details.playtime))
      setSavedHours(details.playtime ?? null)
      setHoursError('')
      setPlayedOn(details.playedOn ?? null)
      setPlayedOnError('')
      setPickerOpen(false)
      setFilter('')
      setCustomDraft('')
      setCustom(false)
      return
    }

    const incomingHours = details.playtime ?? null
    if (!Object.is(incomingHours, lastPlaytime.current)) {
      lastPlaytime.current = incomingHours
      if (hoursEditing || hoursSaveInFlight.current) pendingPlaytime.current = incomingHours
      else {
        pendingPlaytime.current = undefined
        setSavedHours(incomingHours)
        setHoursDraft(hoursText(incomingHours))
        setHoursError('')
      }
    }
    const incomingPlayedOn = details.playedOn ?? null
    if (!Object.is(incomingPlayedOn, lastPlayedOn.current)) {
      lastPlayedOn.current = incomingPlayedOn
      if (pickerOpen) pendingPlayedOn.current = incomingPlayedOn
      else {
        pendingPlayedOn.current = undefined
        setPlayedOn(incomingPlayedOn)
        setPlayedOnError('')
      }
    }
  }, [details.playedOn, details.playtime, itemId])

  useEffect(() => { if (hoursEditing) hoursRef.current?.focus() }, [hoursEditing])
  useEffect(() => { if (pickerOpen && custom) pickerInputRef.current?.focus() }, [pickerOpen, custom])
  useEffect(() => {
    if (!pickerOpen) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target)) {
        setPickerOpen(false); setCustom(false); setFilter(''); setCustomDraft('')
      }
    }
    document.addEventListener('pointerdown', dismissOutside, true)
    return () => document.removeEventListener('pointerdown', dismissOutside, true)
  }, [pickerOpen])
  useLayoutEffect(() => {
    if (!pickerOpen || !pickerMenuRef.current || !pickerButtonRef.current) return
    const placeMenu = () => {
      const trigger = pickerButtonRef.current?.getBoundingClientRect()
      if (!trigger) return
      const gutter = 12
      let clipTop = 0
      let clipBottom = window.innerHeight
      for (let ancestor = pickerRef.current?.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const overflow = getComputedStyle(ancestor).overflowY
        if (overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden' || overflow === 'clip') {
          const bounds = ancestor.getBoundingClientRect()
          clipTop = Math.max(clipTop, bounds.top)
          clipBottom = Math.min(clipBottom, bounds.bottom)
        }
      }
      const below = Math.max(0, clipBottom - trigger.bottom - gutter)
      const above = Math.max(0, trigger.top - clipTop - gutter)
      const placement = below >= above ? 'below' : 'above'
      setPickerPlacement(placement)
      setPickerAvailableHeight(Math.max(1, Math.max(below, above)))
    }
    placeMenu()
    window.addEventListener('resize', placeMenu)
    window.addEventListener('scroll', placeMenu, true)
    return () => {
      window.removeEventListener('resize', placeMenu)
      window.removeEventListener('scroll', placeMenu, true)
    }
  }, [pickerOpen, custom, filter])

  const cancelHours = () => {
    hoursGeneration.current += 1
    hoursSaveInFlight.current = false
    skipHoursBlur.current = true
    const canceledValue = pendingPlaytime.current === undefined ? savedHours : pendingPlaytime.current
    pendingPlaytime.current = undefined
    setSavedHours(canceledValue)
    setHoursDraft(hoursText(canceledValue))
    setHoursEditing(false)
    setHoursError('')
  }

  const saveHours = async () => {
    if (hoursSaveInFlight.current) return
    skipHoursBlur.current = false
    const trimmed = hoursDraft.trim()
    let value: number | null
    if (!trimmed) value = null
    else {
      value = Number(trimmed)
      if (!Number.isFinite(value) || value < 0) { setHoursError('Enter zero or more hours.'); return }
    }
    if (Object.is(value, savedHours)) { setHoursEditing(false); setHoursError(''); return }

    hoursSaveInFlight.current = true
    const generation = ++hoursGeneration.current
    const identity = identityGeneration.current
    const targetItemId = itemId
    try {
      await save({ itemId: targetItemId, playtime: value })
      if (activeItemId.current !== targetItemId || identityGeneration.current !== identity || hoursGeneration.current !== generation) return
      lastPlaytime.current = value
      pendingPlaytime.current = undefined
      setSavedHours(value)
      setHoursDraft(hoursText(value))
      setHoursError('')
      setHoursEditing(false)
    } catch {
      if (activeItemId.current === targetItemId && identityGeneration.current === identity && hoursGeneration.current === generation) setHoursError('Could not save hours. Try again.')
    } finally {
      if (hoursGeneration.current === generation) hoursSaveInFlight.current = false
    }
  }

  const choose = async (value: string | null) => {
    const targetItemId = itemId
    const generation = ++playedOnGeneration.current
    const identity = identityGeneration.current
    setPlayedOn(value)
    setPlayedOnError('')
    setPickerOpen(false)
    if (pendingPlayedOn.current !== undefined) {
      setPlayedOn(pendingPlayedOn.current)
      pendingPlayedOn.current = undefined
    }
    setCustom(false)
    setFilter('')
    setCustomDraft('')
    requestAnimationFrame(() => pickerButtonRef.current?.focus())
    try {
      await save({ itemId: targetItemId, playedOn: value })
      if (activeItemId.current === targetItemId && identityGeneration.current === identity && playedOnGeneration.current === generation) lastPlayedOn.current = value
    } catch {
      if (activeItemId.current === targetItemId && identityGeneration.current === identity && playedOnGeneration.current === generation) {
        setPlayedOn(lastPlayedOn.current)
        setPlayedOnError('Could not save Played on. Try again.')
      }
    }
  }

  const closePicker = () => {
    setPickerOpen(false)
    setCustom(false)
    setFilter('')
    setCustomDraft('')
    requestAnimationFrame(() => pickerButtonRef.current?.focus())
  }
  const options = PLAYED_ON_PRESETS.filter(value => value.toLowerCase().includes(filter.toLowerCase()))

  return <div className="cmd-game-tracking" aria-label="Game tracking">
    <div className="cmd-game-tracking-row"><span className="cmd-detail-field-label">Total playtime</span>
      {hoursEditing ? <div className="cmd-game-hours-editor">
        <label className="sr-only" htmlFor={`game-hours-${itemId}`}>Total playtime in hours</label>
        <input ref={hoursRef} id={`game-hours-${itemId}`} type="number" min="0" step="any" value={hoursDraft} onChange={event => { setHoursDraft(event.target.value); setHoursError('') }} aria-invalid={Boolean(hoursError)}
          onBlur={event => {
            if (skipHoursBlur.current) { skipHoursBlur.current = false; return }
            if ((event.relatedTarget as HTMLElement | null)?.closest('.cmd-game-hours-editor')) return
            void saveHours()
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); void saveHours() }
            if (event.key === 'Escape') { event.preventDefault(); cancelHours() }
          }} />
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => void saveHours()}>Save</button>
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={cancelHours}>Cancel</button>
        {hoursError && <span role="alert">{hoursError}</span>}
      </div> : <button type="button" className="cmd-game-edit-value" onClick={() => { skipHoursBlur.current = false; setHoursEditing(true); setHoursDraft(hoursText(savedHours)); setHoursError('') }}>{savedHours == null ? 'Add hours' : `${savedHours} h`} <span aria-hidden="true">✎</span></button>}
    </div>
    <div className="cmd-game-tracking-row"><span className="cmd-detail-field-label">Played on</span>
      <div ref={pickerRef} className="cmd-game-picker" onBlur={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setPickerOpen(false); setCustom(false); setFilter(''); setCustomDraft('')
        }
      }}>
        <button ref={pickerButtonRef} type="button" className="cmd-game-edit-value" aria-expanded={pickerOpen} aria-haspopup="listbox" onClick={() => { setPickerOpen(true); setFilter(''); setCustomDraft('') }}>{playedOn ?? 'Not set'} <span className={`cmd-game-picker-chevron${pickerOpen ? ' is-open' : ''}`} aria-hidden="true">⌄</span></button>
        {pickerOpen && <div ref={pickerMenuRef} className={`cmd-game-picker-menu is-${pickerPlacement}`} style={{ '--cmd-game-picker-available-height': `${pickerAvailableHeight}px` } as CSSProperties} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closePicker() } }}>
          <input aria-label="Search played on" placeholder="Search or choose…" value={filter} onChange={event => { setFilter(event.target.value); setCustom(false) }} onClick={() => { setPickerOpen(true); setCustom(false) }} />
          <div role="listbox" aria-label="Played on options">{options.map(option => <button type="button" role="option" aria-selected={playedOn === option} key={option} onClick={() => void choose(option)}>{option}</button>)}</div>
          <button type="button" onClick={() => { setCustom(true); setCustomDraft(playedOn && !PLAYED_ON_PRESETS.includes(playedOn) ? playedOn : ''); setFilter('') }}>Custom…</button>
          {custom && <div className="cmd-game-custom"><label className="sr-only" htmlFor={`game-custom-${itemId}`}>Custom played on</label><input ref={pickerInputRef} id={`game-custom-${itemId}`} value={customDraft} onChange={event => setCustomDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && customDraft.trim()) void choose(customDraft.trim()) }} /><button type="button" onClick={() => { if (customDraft.trim()) void choose(customDraft.trim()) }}>Save</button></div>}
          <button type="button" onClick={() => void choose(null)}>Not set</button>
          <button type="button" onClick={closePicker}>Cancel</button>
        </div>}
        {playedOnError && <span role="alert" className="cmd-game-picker-error">{playedOnError}</span>}
      </div>
    </div>
  </div>
}
