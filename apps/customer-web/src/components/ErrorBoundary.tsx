import { Component, type ReactNode } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";

interface Props {
  label?: string;
  children: ReactNode;
  fallback?: (retry: () => void, message: string) => ReactNode;
}

interface State {
  error: Error | null;
}

/** Shown when a panel's text is not useful to a person. Reconstruction: the bundle's `readableMessage`
 * is not recoverable from the dump, so this is a plain, non-technical fallback. */
function readableMessage(raw: string | undefined): string {
  return raw && raw.length < 160 ? raw : "Something went wrong. Try again.";
}

/** Contains a failure to one panel rather than the whole page. Reconstructed from the `ErrorBoundary`
 * class in `_ssr/router-CbuqDVNT.mjs`. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const message = readableMessage(error.message);
    if (this.props.fallback) return this.props.fallback(this.retry, message);
    return (
      <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-border/60 bg-secondary/25 p-3 text-xs">
        <span className="flex items-center gap-2 font-medium text-foreground">
          <TriangleAlert className="h-4 w-4 text-[color:var(--state-warning)]" aria-hidden />
          {this.props.label ? `${this.props.label} stopped working` : "This panel stopped working"}
        </span>
        <span className="text-muted-foreground">{message}</span>
        <button
          onClick={this.retry}
          className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2 py-1 text-muted-foreground hover:text-foreground"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Try again
        </button>
      </div>
    );
  }
}
