import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** A rendering bug on one page must not blank the whole console: the operator keeps the navigation and can retry. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Page crashed:', error, info.componentStack); }
  componentDidUpdate(prev: { resetKey?: string }) { if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" data-state="crashed" className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-16 text-center">
        <AlertTriangle className="size-5 text-bad" aria-hidden />
        <p className="font-medium">This page hit a problem</p>
        <p className="max-w-md text-sm text-muted-foreground">Something in the data was not what the page expected. The rest of the console still works. Try again, or tell the team what you were doing.</p>
        <p className="max-w-md break-words font-mono text-xs text-ink-4">{this.state.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>Try again</Button>
      </div>
    );
  }
}
