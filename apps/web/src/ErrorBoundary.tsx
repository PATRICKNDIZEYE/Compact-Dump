import { Component, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { reportError } from "@/lib/errorReporting"

/** Keeps a crash in one screen from blanking the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("Compact crashed:", error)
    reportError(error, "boundary", info.componentStack ? `Component stack:${info.componentStack}` : "")
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="flex h-svh flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground">
        <p className="text-lg font-semibold">Something went wrong</p>
        <p className="max-w-sm text-sm text-muted-foreground">Compact hit an unexpected error. Your mail is safe. Reload to continue.</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    )
  }
}
