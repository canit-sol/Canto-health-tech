import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { DSButton, DSCard } from '../design-system';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred while rendering this page.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Unhandled application error:', error, info);
  }

  handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
          <div className="w-full max-w-md">
            <DSCard surface="white" padding="lg" className="text-center flex flex-col items-center">
              <div
                className="w-14 h-14 rounded-2xl bg-status-dangerBg border border-status-dangerBorder text-status-dangerInk flex items-center justify-center mb-4"
                aria-hidden="true"
              >
                <AlertTriangle className="w-7 h-7" />
              </div>

              <h1 className="text-ds-h2 text-ink mb-2">
                Something went wrong
              </h1>

              <p className="text-sm text-ink-body leading-relaxed mb-6">
                We hit an unexpected display error. Reload the page to restore your workspace.
              </p>

              <DSButton
                type="button"
                variant="primary"
                size="md"
                onClick={this.handleReload}
                icon={<RefreshCw className="w-4 h-4" />}
              >
                Reload page
              </DSButton>
            </DSCard>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
