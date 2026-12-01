import { useMutation } from 'convex/react'
import { useRef } from 'react'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import type { CreateItemRequest } from '@/lib/domain'

type Payload = CreateItemRequest & { submissionToken: string }

export function validatePaletteManual(payload: CreateItemRequest) {
  const remote = payload.coverImage?.trim() || null
  if (!remote) return
  if (remote.length > 2000) throw new Error('Artwork URL is too long')
  let url: URL
  try { url = new URL(remote) } catch { throw new Error('Enter a valid HTTPS cover URL.') }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Cover URL must use HTTPS without credentials.')
}

/** Manual add always works without a provider. A retry with the same token reuses the item it already made. */
export function usePaletteManual() {
  const create = useMutation(api.items.create)
  const created = useRef(new Map<string, Id<'items'>>())
  return async (payload: Payload) => {
    validatePaletteManual(payload)
    const token = payload.submissionToken
    let id = created.current.get(token)
    if (!id) {
      const remote = payload.coverImage?.trim()
      id = (await create({ category: payload.category, title: payload.title, year: payload.year ?? null, status: payload.status ?? 'queued', note: payload.notes ?? '', ...(remote ? { coverUrl: remote } : {}) })).id
      created.current.set(token, id)
    }
    return { item: { id: String(id) } }
  }
}
