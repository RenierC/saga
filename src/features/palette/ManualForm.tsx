import { useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { isYear, YEAR_PROBLEM } from '@convex/shared/year'
import { Kbd, platformModifier } from '@/components/saga/ShortcutTooltip'
import { CoverImage } from '@/components/saga/CoverImage'
import { Picker, PickerButton } from '@/components/saga/Picker'
import { Button } from '@/components/ui/button'
import type { Category } from '@/lib/categories'
import { STATUSES, statusWord, type Status } from '@/lib/status'
import { cn, errorText } from '@/lib/utils'
import { CategoryChips } from './CategoryChips'
import { useAddItem, type ManualDraft } from './usePaletteData'

type Problems = { title?: string; year?: string; cover?: string; save?: string }

/** Checks a draft; each problem is worded for the field it sits under. */
function draftProblems(draft: ManualDraft): Problems {
  const problems: Problems = {}
  if (!draft.title) problems.title = 'Add a title.'
  if (draft.year !== null && !isYear(draft.year)) problems.year = `${YEAR_PROBLEM}.`
  if (draft.coverUrl) {
    try {
      const url = new URL(draft.coverUrl)
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error()
      if (draft.coverUrl.length > 2000) problems.cover = 'That link is too long.'
    } catch {
      problems.cover = 'Cover URL has to start with https://'
    }
  }
  return problems
}

const inputClass =
  't-body h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring disabled:opacity-50 max-md:h-touch'

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="t-label">{label}</span>
      {children}
      {error && (
        <span className="t-body text-destructive" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

/** The cover tile: the typed cover once it loads, else the one placeholder with the title. */
function CoverTile({ url, title, category }: { url: string; title: string; category: Category }) {
  return (
    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-cover bg-surface-raised">
      <CoverImage src={url.startsWith('https://') ? url : null} alt="Cover preview" title={title} category={category} />
    </div>
  )
}

/** Manual entry: always works without a provider. A back link and the category chips on top, the cover tile beside
 * title, status and year, then notes and the cover URL. Each problem sits under its own field. ⌘/Ctrl+Enter adds. */
export function ManualForm({
  categories,
  category,
  onCategory,
  initialTitle,
  onBack,
  onAdded,
}: {
  categories: Category[]
  category: Category
  onCategory: (category: Category) => void
  initialTitle: string
  onBack: () => void
  onAdded: (category: Category, itemId: string, title: string) => void
}) {
  const add = useAddItem()
  const [title, setTitle] = useState(initialTitle)
  const [status, setStatus] = useState<Status>('queued')
  const [year, setYear] = useState('')
  const [note, setNote] = useState('')
  const [cover, setCover] = useState('')
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<Problems>({})

  const submit = async () => {
    if (busy) return
    const draft: ManualDraft = {
      category,
      title: title.trim(),
      year: year.trim() ? Number(year) : null,
      status,
      note,
      coverUrl: cover.trim() || null,
    }
    const found = draftProblems(draft)
    setProblems(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      onAdded(category, await add.manual(draft), draft.title)
    } catch (cause) {
      setProblems({ save: errorText(cause, `Couldn’t add ${draft.title}. Try again.`) })
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          void submit()
        }
      }}
    >
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="quiet" size="sm" className="px-2" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
          <span aria-hidden="true" className="h-4 w-px bg-border" />
          <h2 className="t-section">Add manually</h2>
        </div>
        <CategoryChips
          mode="single"
          className="-mx-3 px-3"
          categories={categories}
          value={[category]}
          disabled={busy}
          onChange={([next]) => next && onCategory(next)}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-4 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
          <CoverTile url={cover.trim()} title={title.trim()} category={category} />
          <div className="flex min-w-0 flex-col gap-3">
            <Field label="Title" error={problems.title}>
              <input
                className={inputClass}
                value={title}
                autoFocus
                disabled={busy}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="t-label">Status</span>
                <Picker
                  label="Status"
                  trigger={
                    <PickerButton
                      label="Status"
                      value={statusWord(status, category)}
                      className="h-9 w-full justify-between max-md:h-touch"
                    />
                  }
                  value={status}
                  options={STATUSES.map((value) => ({ value, label: statusWord(value, category) }))}
                  onChange={setStatus}
                />
              </div>
              <Field label="Year" error={problems.year}>
                <input
                  className={cn(inputClass, 't-value')}
                  inputMode="numeric"
                  value={year}
                  disabled={busy}
                  onChange={(event) => setYear(event.target.value)}
                />
              </Field>
            </div>
          </div>
        </div>
        <Field label="Notes">
          <textarea
            className={cn(inputClass, 'h-24 resize-y py-2')}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <Field label="Cover URL" error={problems.cover}>
          <input
            className={inputClass}
            placeholder="https://"
            value={cover}
            disabled={busy}
            onChange={(event) => setCover(event.target.value)}
          />
        </Field>
        {problems.save && (
          <p className="t-body text-destructive" role="alert">
            {problems.save}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        <span className="t-label mr-auto max-md:hidden">
          <Kbd>{platformModifier()}</Kbd> <Kbd>↵</Kbd> adds
        </span>
        <Button type="button" variant="quiet" size="sm" onClick={onBack} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? 'Adding' : 'Add'}
        </Button>
      </div>
    </form>
  )
}
