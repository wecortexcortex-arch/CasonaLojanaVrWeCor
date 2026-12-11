import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AppErrorBoundaryProps {
  scopeLabel: string;
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Error inesperado de interfaz',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF6F0] p-6 text-[#3B2314]">
          <div className="max-w-md rounded-2xl border border-[#B85A3A]/35 bg-white p-6 text-center shadow-lg">
            <AlertTriangle className="mx-auto h-10 w-10 text-[#B85A3A]" />
            <h2 className="mt-3 font-display text-2xl font-bold">
              Inconveniente temporal en {this.props.scopeLabel}
            </h2>
            <p className="mt-2 text-xs opacity-75">
              Aislamos este fallo automáticamente para no afectar el resto del sistema.
            </p>
            <div className="mt-3 rounded-lg bg-[#FAF6F0] p-2 font-mono text-[11px] text-[#B85A3A]">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#1F5E4B] px-4 py-2 text-xs font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recargar vista
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
