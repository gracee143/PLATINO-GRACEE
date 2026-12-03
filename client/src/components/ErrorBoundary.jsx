import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error, info) {
    // Keep diagnostics in the console without exposing stack traces in the UI.
    console.error('[ui] Unhandled render error:', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: 'var(--page, #f4f6f4)' }}>
          <div className="card" style={{ maxWidth: 480, width: '100%' }}>
            <div className="card-body p-4 text-center">
              <i className="bi bi-exclamation-octagon text-danger display-5 d-block mb-2" />
              <h1 className="h5 mb-2">Something went wrong</h1>
              <p className="small text-muted mb-3">{this.state.message}</p>
              <div className="d-flex justify-content-center gap-2">
                <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                  Reload page
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => {
                    this.setState({ hasError: false, message: '' });
                    window.location.href = '/';
                  }}
                >
                  Go to home
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
