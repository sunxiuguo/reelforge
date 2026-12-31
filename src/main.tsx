import { Component, StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/studio.css';
import { App } from './App.tsx';

class StudioErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected workbench error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100svh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            background: '#0b0c0e',
            color: '#f3f1ec',
            fontFamily: 'Inter, -apple-system, sans-serif',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20 }}>ReelForge Workbench Recovered From Error</h1>
          <p style={{ margin: 0, color: '#969da9', maxWidth: 520, textAlign: 'center' }}>
            {this.state.message}
          </p>
          <button
            type="button"
            className="rf-btn rf-btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload Workbench
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root mount element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <StudioErrorBoundary>
      <App />
    </StudioErrorBoundary>
  </StrictMode>,
);
