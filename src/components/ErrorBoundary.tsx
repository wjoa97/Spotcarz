import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Ha ocurrido un error inesperado.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8F9FA] dark:bg-[#090A0D] text-[#111318] dark:text-[#F4F5F7]">
          <div className="max-w-md w-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] rounded-2xl p-6 text-center">
            <h2 className="font-display text-xl font-bold mb-2">Algo salió mal</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-5 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#DC2626] text-white hover:bg-[#B91C1C] transition-colors"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
