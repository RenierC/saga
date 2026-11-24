import { type ReactNode } from 'react'
import { ConvexProvider, ConvexReactClient } from 'convex/react'
import { BooksPortProvider } from './BooksContext'

export function ConvexClientGate({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  return <ConvexProvider client={client}><BooksPortProvider>{children}</BooksPortProvider></ConvexProvider>
}
