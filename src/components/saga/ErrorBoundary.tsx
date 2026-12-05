import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

/** Shows a failure with a Retry that remounts the children (Convex hooks throw when a query fails). */
export class ErrorBoundary extends Component<{ children: ReactNode; message?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        role="alert"
        className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center text-foreground"
      >
        <p>{this.props.message ?? 'This page couldn’t load.'}</p>
        <Button variant="secondary" size="sm" onClick={() => this.setState({ failed: false })}>
          Retry
        </Button>
      </div>
    )
  }
}
