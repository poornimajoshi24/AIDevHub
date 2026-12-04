import React from 'react';

/** Shows a recovery screen instead of a blank page if a component crashes. */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('UI crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md px-5 py-24 text-center">
        <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
        <p className="mt-2 text-muted">Reload to try again. If it keeps happening, the error is in the browser console.</p>
        <button onClick={() => window.location.reload()} className="mt-6 rounded bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
          Reload page
        </button>
      </div>
    );
  }
}
