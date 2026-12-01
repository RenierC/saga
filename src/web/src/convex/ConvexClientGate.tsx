import { type ReactNode } from 'react'
import { ConvexProvider, type ConvexReactClient } from 'convex/react'
import { BooksPortProvider } from './BooksContext'
import { QueryErrorBoundary } from './QueryErrorBoundary'

export function ConvexClientGate({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  return <ConvexProvider client={client}><QueryErrorBoundary><BooksPortProvider>{children}</BooksPortProvider></QueryErrorBoundary></ConvexProvider>
}
