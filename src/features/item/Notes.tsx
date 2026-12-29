import { lazy, Suspense, type ComponentProps } from 'react'

// The editor is about 40% of the app's code, so it has its own file and the first page doesn't wait for it. The download
// starts with the app, not with the first item: it's normally here by then, and a tab left open across a deploy
// doesn't ask for a file that is gone.
const editor = import('./NotesEditor')
const NotesEditor = lazy(async () => ({ default: (await editor).NotesEditor }))

/** The personal note (see `NotesEditor`), with its empty box while the editor loads. */
export function Notes(props: ComponentProps<typeof NotesEditor>) {
  return (
    <Suspense fallback={<div className="h-16 rounded-md bg-surface" />}>
      <NotesEditor {...props} />
    </Suspense>
  )
}
