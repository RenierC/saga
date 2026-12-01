import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CATEGORIES, type CategoryKey } from './categories'

const STORAGE_KEY = 'saga-category-preferences'
const DEFAULT_ORDER = CATEGORIES.map((category) => category.key)
type Snapshot = { categoryOrder: CategoryKey[]; visibleCategories: CategoryKey[] }
type CategoryPreferencesValue = Snapshot & {
  isVisible: (category: string) => boolean
  setVisible: (category: CategoryKey, visible: boolean) => void
  moveCategory: (category: CategoryKey, targetIndex: number) => void
  restoreDefaults: () => void
}
const defaultSnapshot: Snapshot = { categoryOrder: DEFAULT_ORDER, visibleCategories: DEFAULT_ORDER }
const noop = () => {}
const defaultValue: CategoryPreferencesValue = {
  ...defaultSnapshot,
  isVisible: (category) => DEFAULT_ORDER.includes(category as CategoryKey),
  setVisible: noop,
  moveCategory: noop,
  restoreDefaults: noop,
}
const CategoryPreferencesContext = createContext<CategoryPreferencesValue>(defaultValue)
const valid = (value: unknown): value is CategoryKey => DEFAULT_ORDER.includes(value as CategoryKey)

function normalize(value: unknown): Snapshot {
  if (!value || typeof value !== 'object') return defaultSnapshot
  const record = value as Record<string, unknown>
  const rawOrder = Array.isArray(record.categoryOrder) ? record.categoryOrder : []
  const order = [...new Set(rawOrder.filter(valid))]
  for (const category of DEFAULT_ORDER) if (!order.includes(category)) order.push(category)
  const rawVisible = Array.isArray(record.visibleCategories) ? record.visibleCategories : DEFAULT_ORDER
  const visibleSet = new Set(rawVisible.filter(valid))
  const visibleCategories = order.filter((category) => visibleSet.has(category))
  if (visibleCategories.length === 0) visibleCategories.push(order[0] ?? DEFAULT_ORDER[0])
  return { categoryOrder: order, visibleCategories }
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
  const setVisible = useCallback((category: CategoryKey, visible: boolean) => {
    setSnapshot((current) => {
      if (!current.categoryOrder.includes(category)) return current
      const selected = current.visibleCategories.includes(category)
      if (selected === visible || (!visible && current.visibleCategories.length <= 1)) return current
      const visibleSet = new Set(current.visibleCategories)
      if (visible) visibleSet.add(category)
      else visibleSet.delete(category)
      const next = { ...current, visibleCategories: current.categoryOrder.filter((key) => visibleSet.has(key)) }
      persist(next)
      return next
    })
  }, [])
  const moveCategory = useCallback((category: CategoryKey, targetIndex: number) => {
    setSnapshot((current) => {
      const sourceIndex = current.categoryOrder.indexOf(category)
      if (sourceIndex < 0) return current
      const order = [...current.categoryOrder]
      order.splice(sourceIndex, 1)
      order.splice(Math.max(0, Math.min(order.length, targetIndex)), 0, category)
      if (order.every((key, index) => key === current.categoryOrder[index])) return current
      const visible = new Set(current.visibleCategories)
      const next = { categoryOrder: order, visibleCategories: order.filter((key) => visible.has(key)) }
      persist(next)
      return next
    })
  }, [])
  const restoreDefaults = useCallback(() => {
    setSnapshot(defaultSnapshot)
    persist(defaultSnapshot)
  }, [])
  const isVisible = useCallback(
    (category: string) => snapshot.visibleCategories.includes(category as CategoryKey),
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
