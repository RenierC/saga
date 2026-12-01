import { type ReactNode } from 'react'
import { ConvexProvider, type ConvexReactClient } from 'convex/react'
import { QueryErrorBoundary } from './QueryErrorBoundary'

export function ConvexClientGate({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  return <ConvexProvider client={client}><QueryErrorBoundary>{children}</QueryErrorBoundary></ConvexProvider>
}
