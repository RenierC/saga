import { useSearchParams } from 'react-router-dom'
import { isStatus, type Status } from './status'

export const SORTS = [
  { value: 'added', label: 'Newest' },
  { value: 'rating', label: 'Rating' },
  { value: 'title', label: 'A-Z' },
] as const
export type Sort = (typeof SORTS)[number]['value']

/** The gallery view lives in the URL: `?status=` (absent = all) and `?sort=` (absent = newest). */
export function parseGalleryParams(search: string | URLSearchParams): { status: Status | undefined; sort: Sort } {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const status = params.get('status')
  const sort = SORTS.find((option) => option.value === params.get('sort'))?.value ?? 'added'
  return { status: isStatus(status) ? status : undefined, sort }
}

export function useGalleryParams() {
  const [params] = useSearchParams()
  return parseGalleryParams(params)
}
