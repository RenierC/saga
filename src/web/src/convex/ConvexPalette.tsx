import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { CommandPaletteView, type PaletteHooks } from '@/components/CommandPalette/CommandPalette'
import { PickedFormView, type PickedFormProps } from '@/components/CommandPalette/PickedForm'
import { useCommandPaletteShortcuts, useHubOpenAddBridge } from '@/components/CommandPalette/useCommandPalette'
import { useLibraryNavigate } from './useLibraryNavigate'
import { usePaletteProviders } from './usePaletteProviders'
import { providerHit, type ProviderSelection } from './paletteProviders'
import type { RecentLibraryItem } from '@/components/CommandPalette/data'
import { usePaletteManual, validatePaletteManual } from './usePaletteManual'
import { useOptionalLibrarySession } from '@/lib/LibrarySession'

const ManualContext = createContext<ReturnType<typeof usePaletteManual> | null>(null)
function ConvexPaletteForm(props: PickedFormProps) {
  const create = useContext(ManualContext)
  const navigateOwned = useLibraryNavigate()
  const session = useOptionalLibrarySession()
  if (!create) throw new Error('Manual palette binding is missing')
  return <PickedFormView {...props} create={create} preflight={validatePaletteManual} navigateOwned={navigateOwned} isCurrent={session?.isCurrent} />
}

function sourceOf(selection: ProviderSelection) {
  return selection.category === 'books' ? selection.row.provider : selection.category === 'anime' ? 'kitsu' : selection.category === 'movies' ? 'cinemeta' : selection.category === 'series' ? 'tvmaze' : 'steam'
}

export function ConvexPalette() {
  useCommandPaletteShortcuts()
  useHubOpenAddBridge()
  const [selections, setSelections] = useState<ProviderSelection[]>([])
  const providers = usePaletteProviders(selections)
  const createManual = usePaletteManual()
  const current = useRef(providers)
  current.current = providers
  const rows = useRef<ProviderSelection[]>([])
  const hooks = useMemo<PaletteHooks>(() => {
    const resolveExternal: ReturnType<PaletteHooks['useSagaApi']>['resolveExternal'] = async ({ q, category }, signal) => {
      if (!category) throw new Error('Choose a category')
      const selected = await current.current.search(category, q)
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      rows.current = selected
      setSelections(selected)
      return { results: selected.map(selection => {
        const hit = providerHit(selection)
        const source = sourceOf(selection)
        return { ...hit, source, externalId: selection.row.id, canonicalUrl: 'canonicalUrl' in selection.row ? selection.row.canonicalUrl : null, details: null }
      }), outcomes: [{ category, status: 'success' as const }] }
    }
    return {
    useNavigate: useLibraryNavigate,
    useAllItems: () => {
      const result = useQuery(api.runtime.paletteLibrary, { text: '', categories: [] })
      return { data: result?.map(row => ({ ...row, id: String(row.id), createdAt: new Date(row.created).toISOString() })) }
    },
    useSearch: (text, _category, categories) => {
      const result = useQuery(api.runtime.paletteLibrary, { text, categories: categories ?? [] })
      return { data: result?.map(row => ({ ...row, id: String(row.id) })) }
    },
    useSagaApi: () => ({ resolveExternal }),
    useCreateItem: () => {
      const selectedRows = rows.current
      return { mutateAsync: async payload => {
      const selection = selectedRows.find(row => row.category === payload.category && row.row.id === payload.providerIdentity?.externalId && sourceOf(row) === payload.providerIdentity.source)
      if (!selection) throw new Error('The selected provider result is no longer available. Search again.')
      const result = await current.current.create(selection, payload.submissionToken)
      return { item: { id: String(result.id) } }
      } }
    },
    }
  }, [])
  const findMatch = (hit: { category: string; source?: string; externalId?: string | null }): RecentLibraryItem | null => {
    const selection = rows.current.find(row => row.category === hit.category && row.row.id === hit.externalId && sourceOf(row) === hit.source)
    const id = selection && providers.match(selection)
    return id && selection ? { ...providerHit(selection), id: String(id), createdAt: '' } : null
  }
  return <ManualContext.Provider value={createManual}><CommandPaletteView hooks={hooks} Form={ConvexPaletteForm} findMatch={findMatch} /></ManualContext.Provider>
}
