import { useState, type ReactNode } from 'react'
import { ConvexProvider, ConvexReactClient } from 'convex/react'
import { BooksPortProvider } from './BooksContext'

export function ConvexClientGate({ url, children }: { url: string; children: ReactNode }) {
  const [client] = useState(() => new ConvexReactClient(url))
  return <ConvexProvider client={client}><BooksPortProvider>{children}</BooksPortProvider></ConvexProvider>
}
