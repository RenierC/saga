import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CATEGORY_ORDER, isCategory, type Category } from './categories'

const STORAGE_KEY = 'saga-category-preferences'
/** At least one: a category can't be hidden when it is the last one shown. */
type NonEmptyCategories = [Category, ...Category[]]
const DEFAULT_ORDER: NonEmptyCategories = [...CATEGORY_ORDER]
type Snapshot = { categoryOrder: Category[]; visibleCategories: NonEmptyCategories }
type CategoryPreferencesValue = Snapshot & {
  isVisible: (category: string) => boolean
  setVisible: (category: Category, visible: boolean) => void
  moveCategory: (category: Category, targetIndex: number) => void
  restoreDefaults: () => void
}
const defaultSnapshot: Snapshot = { categoryOrder: DEFAULT_ORDER, visibleCategories: DEFAULT_ORDER }
const noop = () => {}
const defaultValue: CategoryPreferencesValue = {
  ...defaultSnapshot,
  isVisible: isCategory,
  setVisible: noop,
  moveCategory: noop,
  restoreDefaults: noop,
}
const CategoryPreferencesContext = createContext<CategoryPreferencesValue>(defaultValue)

/** The shown categories, in the user's order. Should none be left, the first of the order is shown. */
function visibleIn(order: Category[], shown: Set<Category>): NonEmptyCategories {
  const [first, ...rest] = order.filter((category) => shown.has(category))
  return first ? [first, ...rest] : [order[0] ?? DEFAULT_ORDER[0]]
}

function normalize(value: unknown): Snapshot {
  if (!value || typeof value !== 'object') return defaultSnapshot
  const record = value as Record<string, unknown>
  const rawOrder = Array.isArray(record.categoryOrder) ? record.categoryOrder : []
  const order = [...new Set(rawOrder.filter(isCategory))]
  for (const category of DEFAULT_ORDER) if (!order.includes(category)) order.push(category)
  const rawVisible = Array.isArray(record.visibleCategories) ? record.visibleCategories : DEFAULT_ORDER
  return { categoryOrder: order, visibleCategories: visibleIn(order, new Set(rawVisible.filter(isCategory))) }
}

function readStorage(): Snapshot {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (!stored) return defaultSnapshot
    const parsed = normalize(JSON.parse(stored))
    return parsed
  } catch {
    return defaultSnapshot
  }
}

function persist(snapshot: Snapshot) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...snapshot }))
  } catch {
    /* keep this tab usable */
  }
}

export function CategoryPreferencesProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(readStorage)
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      if (event.key === null) setSnapshot(defaultSnapshot)
      else if (event.newValue == null) setSnapshot(defaultSnapshot)
      else {
        try {
          setSnapshot(normalize(JSON.parse(event.newValue)))
        } catch {
          setSnapshot(defaultSnapshot)
        }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const setVisible = useCallback((category: Category, visible: boolean) => {
    setSnapshot((current) => {
      if (!current.categoryOrder.includes(category)) return current
      const selected = current.visibleCategories.includes(category)
      if (selected === visible || (!visible && current.visibleCategories.length <= 1)) return current
      const visibleSet = new Set(current.visibleCategories)
      if (visible) visibleSet.add(category)
      else visibleSet.delete(category)
      const next = { ...current, visibleCategories: visibleIn(current.categoryOrder, visibleSet) }
      persist(next)
      return next
    })
  }, [])
  const moveCategory = useCallback((category: Category, targetIndex: number) => {
    setSnapshot((current) => {
      const sourceIndex = current.categoryOrder.indexOf(category)
      if (sourceIndex < 0) return current
      const order = [...current.categoryOrder]
      order.splice(sourceIndex, 1)
      order.splice(Math.max(0, Math.min(order.length, targetIndex)), 0, category)
      if (order.every((key, index) => key === current.categoryOrder[index])) return current
      const next = { categoryOrder: order, visibleCategories: visibleIn(order, new Set(current.visibleCategories)) }
      persist(next)
      return next
    })
  }, [])
  const restoreDefaults = useCallback(() => {
    setSnapshot(defaultSnapshot)
    persist(defaultSnapshot)
  }, [])
  const isVisible = useCallback(
    (category: string) => isCategory(category) && snapshot.visibleCategories.includes(category),
    [snapshot.visibleCategories],
  )
  const value = useMemo(
    () => ({ ...snapshot, isVisible, setVisible, moveCategory, restoreDefaults }),
    [snapshot, isVisible, setVisible, moveCategory, restoreDefaults],
  )
  return <CategoryPreferencesContext.Provider value={value}>{children}</CategoryPreferencesContext.Provider>
}

export function useCategoryPreferences() {
  return useContext(CategoryPreferencesContext)
}
