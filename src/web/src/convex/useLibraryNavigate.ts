import { useCallback } from 'react'
import { useNavigate, type NavigateFunction, type To, type NavigateOptions } from 'react-router-dom'
import { useOptionalLibrarySession } from '@/lib/LibrarySession'

// Async handlers from an old library may finish after a switch. Their writes
// stay on the original client, but their navigation must not affect this view.
export function useLibraryNavigate(): NavigateFunction {
  const navigate = useNavigate()
  const session = useOptionalLibrarySession()
  return useCallback(((to: To | number, options?: NavigateOptions) => {
    if (session && !session.isCurrent()) return
    if (typeof to === 'number') return navigate(to)
    return navigate(to, options)
  }) as NavigateFunction, [navigate, session])
}
