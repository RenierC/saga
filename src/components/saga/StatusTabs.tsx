import { useEffect, useRef, useState } from 'react'
import type { CategoryKey } from '@/lib/categories'
import { STATUSES, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'

/** Status tabs with the count on the selected tab only, and an underline that slides to it. */
export function StatusTabs({
  category,
  value,
  count,
  onChange,
}: {
  category: CategoryKey | 'all'
  value: Status | 'all'
  count: number | undefined
  onChange: (value: Status | 'all') => void
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [bar, setBar] = useState({ left: 0, width: 0 })
  useEffect(() => {
    const node = refs.current[value]
    if (!node) return
    // Re-measure when the tabs reflow (resize, fonts arriving), not only when the selection changes.
    const measure = () =>
      setBar((bar) =>
        bar.left === node.offsetLeft && bar.width === node.offsetWidth
          ? bar
          : { left: node.offsetLeft, width: node.offsetWidth },
      )
    measure()
    const observer = new ResizeObserver(measure)
    if (node.parentElement) observer.observe(node.parentElement)
    return () => observer.disconnect()
  }, [value, category])
  const tabs: (Status | 'all')[] = ['all', ...STATUSES]
  return (
    <div className="relative -mb-px flex min-w-0 gap-4 overflow-x-auto" role="tablist" aria-label="Status">
      {tabs.map((tab) => {
        const selected = tab === value
        return (
          <button
            key={tab}
            ref={(node) => {
              refs.current[tab] = node
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab)}
            className={cn(
              't-body flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors duration-fast',
              selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab === 'all' ? 'All' : statusWord(tab, category)}
            {selected && count !== undefined && <span className="t-value text-xs text-muted-foreground">{count}</span>}
          </button>
        )
      })}
      <span
        aria-hidden="true"
        className="absolute bottom-0 h-0.5 rounded-full bg-foreground transition-[left,width] duration-base ease-out motion-reduce:transition-none"
        style={{ left: bar.left, width: bar.width }}
      />
    </div>
  )
}
