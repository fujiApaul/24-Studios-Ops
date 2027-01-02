import { Component, type ErrorInfo, type ReactNode } from "react";
import { ChevronDown, ChevronUp, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  detailsOpen: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: null,
    detailsOpen: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("Unhandled application error:", error, errorInfo);
    this.setState({
      componentStack: errorInfo.componentStack ?? null,
    });
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleReturnHome = (): void => {
    window.location.assign("/");
  };

  private toggleDetails = (): void => {
    this.setState((prev) => ({ detailsOpen: !prev.detailsOpen }));
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { error, componentStack, detailsOpen } = this.state;
    const errorTitle = error ? `${error.name}: ${error.message}` : "Unknown error";

    return (
      <main className="flex min-h-screen w-full items-center justify-center bg-[#F8F8F7] px-4 py-10 text-[#111111]">
        <div className="w-full max-w-lg rounded-md border border-[#E5E5E3] bg-[#FFFFFF] p-6 sm:p-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/logo-mark.svg"
              alt="24 Studios"
              className="size-8 shrink-0 object-contain"
            />
            <p className="text-[11px] font-semibold tracking-[0.14em] text-[#8F1D21] uppercase">
              Studio Ops · Recovery
            </p>
          </div>

          <h1 className="font-display mt-4 text-2xl font-semibold tracking-tight text-[#111111] sm:text-3xl">
            Something went wrong
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-[#6B7280]">
            The app ran into an unexpected display error. Your studio records
            are saved safely on the server—reloading usually clears this right
            away.
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#8F1D21] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#75171A] focus-visible:ring-2 focus-visible:ring-[#8F1D21]/30 focus-visible:outline-none"
            >
              <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Reload App
            </button>

            <button
              type="button"
              onClick={this.handleReturnHome}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-[#E5E5E3] bg-[#FFFFFF] px-4 text-sm font-medium text-[#111111] transition-colors hover:bg-[#F1F1EF] focus-visible:ring-2 focus-visible:ring-[#8F1D21]/30 focus-visible:outline-none"
            >
              Return to Home
            </button>
          </div>

          <div className="mt-6 border-t border-[#E5E5E3] pt-4">
            <button
              type="button"
              onClick={this.toggleDetails}
              aria-expanded={detailsOpen}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-left text-xs font-semibold tracking-wider text-[#6B7280] uppercase transition-colors hover:text-[#111111] focus-visible:ring-2 focus-visible:ring-[#8F1D21]/30 focus-visible:outline-none"
            >
              <span>Technical Details</span>
              {detailsOpen ? (
                <ChevronUp className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>

            {detailsOpen && (
              <div className="mt-2 max-h-56 overflow-x-auto rounded-md border border-[#E5E5E3] bg-[#F8F8F7] p-3 font-mono text-xs leading-relaxed text-[#111111]">
                <p className="font-semibold break-words">{errorTitle}</p>
                {error?.stack && (
                  <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] text-[#4B5563]">
                    {error.stack}
                  </pre>
                )}
                {componentStack && (
                  <pre className="mt-2 border-t border-[#E5E5E3] pt-2 whitespace-pre-wrap break-words text-[11px] text-[#6B7280]">
                    {componentStack.trim()}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }
}
