import { Component, type ErrorInfo, type ReactNode } from 'react'

// Convex query hooks throw when a server query fails. Remounting subscriptions
// on Retry issues the query again while keeping the tab's library client intact.
export class QueryErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Failure is shown in context. */ }
  render() {
    if (this.state.failed) return <div role="alert" className="p-6 text-foreground">Could not load the library. <button type="button" className="underline" onClick={() => this.setState({failed:false})}>Retry</button></div>
    return this.props.children
  }
}
