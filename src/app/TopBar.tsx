import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowUpDown, Check, ChevronDown } from 'lucide-react'
import { Drawer, sheetRow } from '@/components/saga/Drawer'
import { Picker } from '@/components/saga/Picker'
import { StatusTabs } from '@/components/saga/StatusTabs'
import { categoryOf, getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { parseGalleryParams, SORTS, type Sort } from '@/lib/galleryParams'
import { STATUSES, statusWord, type Status } from '@/lib/status'

/** The shelf's header. Desktop: the category title, status tabs with the count on the selected one, and sort.
 * Phones: the category as the title (it opens the category sheet), then Status and Sort buttons that open sheets. */
export function TopBar({
  category,
  counts,
}: {
  category: CategoryKey
  counts: Record<CategoryKey, number | undefined>
}) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [categoryOpen, setCategoryOpen] = useState(false)
  const { categoryOrder, isVisible } = useCategoryPreferences()
  const { status, sort } = parseGalleryParams(searchParams)
  const label = getCategoryLabel(category)
  const count = counts[category]

  const update = (key: 'status' | 'sort', value: string, defaultValue = '') => {
    const params = new URLSearchParams(searchParams)
    if (value === defaultValue) params.delete(key)
    else params.set(key, value)
    void navigate(`/${category}?${params}`, { replace: true })
  }
  const statusOptions = [
    { value: 'all', label: 'All', count },
    ...STATUSES.map((value) => ({ value, label: statusWord(value, category) })),
  ]
  const sortPicker = (
    <Picker
      icon={<ArrowUpDown size={14} aria-hidden="true" />}
      label="Sort"
      buttonLabel={SORTS.find((option) => option.value === sort)?.label}
      value={sort}
      onChange={(next: Sort) => update('sort', next, 'added')}
      options={SORTS}
    />
  )

  return (
    <>
      <header className="hidden flex-col gap-3 border-b border-border px-5 pt-4 md:flex">
        <h1 className="t-title">{label}</h1>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <StatusTabs
            category={category}
            value={status ?? 'all'}
            count={status ? undefined : count}
            onChange={(next: Status | 'all') => update('status', next === 'all' ? '' : next)}
          />
          <div className="pb-1.5">{sortPicker}</div>
        </div>
      </header>
      <header className="flex flex-col gap-3 border-b border-border px-4 pt-4 pb-3 md:hidden">
        <button
          type="button"
          aria-label={`Category: ${label}`}
          onClick={() => setCategoryOpen(true)}
          className="-ml-1.5 flex w-fit min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-fast hover:bg-hover"
        >
          <h1 className="t-title truncate">{label}</h1>
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </button>
        <div className="grid grid-cols-2 gap-2 [&>*]:justify-between">
          <Picker
            label="Status"
            buttonLabel={status ? statusWord(status, category) : 'All'}
            value={status ?? 'all'}
            onChange={(next) => update('status', next === 'all' ? '' : next)}
            options={statusOptions}
          />
          {sortPicker}
        </div>
      </header>
      <Drawer open={categoryOpen} title="Category" onClose={() => setCategoryOpen(false)}>
        <nav aria-label="Categories" className="flex flex-col gap-1">
          {categoryOrder
            .filter(isVisible)
            .map(categoryOf)
            .map((cat) => (
              <Link
                key={cat.key}
                to={`/${cat.key}`}
                onClick={() => setCategoryOpen(false)}
                aria-current={cat.key === category ? 'page' : undefined}
                className={sheetRow(cat.key === category)}
              >
                <span className="flex items-center gap-2.5">
                  <cat.icon size={16} aria-hidden="true" />
                  {cat.label}
                </span>
                <span className="flex items-center gap-2">
                  <span className="t-value text-muted-foreground">{counts[cat.key]}</span>
                  {cat.key === category ? <Check size={15} aria-hidden="true" /> : <span className="w-[15px]" />}
                </span>
              </Link>
            ))}
        </nav>
      </Drawer>
    </>
  )
}
