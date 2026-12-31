import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

// Recover gracefully when a new deploy invalidates an open tab's lazy chunk
window.addEventListener('vite:preloadError', (event) => {
  const key = 'monopolu_chunk_reload_at';
  try {
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 15000) {
      sessionStorage.setItem(key, String(Date.now()));
      event.preventDefault();
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error occurred.'
    };
  }

  componentDidCatch(error) {
    const isChunkErr =
      /Failed to fetch dynamically imported module|Importing a module script failed/i.test(
        String(error?.message || '')
      );
    if (isChunkErr) {
      const key = 'monopolu_chunk_reload_at';
      try {
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 15000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  render() {
    if (this.state.hasError) {
      const isChunkErr =
        /Failed to fetch dynamically imported module|Importing a module script failed/i.test(
          String(this.state.message || '')
        );
      return (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: '#14261f',
            padding: 20,
            fontFamily: 'Inter, system-ui, sans-serif'
          }}
        >
          <div
            style={{
              maxWidth: 400,
              width: '100%',
              background: '#f8f5ee',
              borderRadius: 16,
              padding: 24,
              textAlign: 'center',
              color: '#18181b',
              boxShadow: '0 20px 50px rgba(0,0,0,0.4)'
            }}
          >
            <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>
              {isChunkErr ? 'A new version is ready' : 'Something went wrong'}
            </h2>
            <p style={{ fontSize: 13, color: '#4a4741', lineHeight: 1.5, marginBottom: 14 }}>
              {isChunkErr
                ? 'Please reload to continue. Your match and room session will reconnect automatically.'
                : this.state.message || 'An unexpected error occurred while rendering.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: 10,
                border: 'none',
                background: '#1d6b4a',
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer'
              }}
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
