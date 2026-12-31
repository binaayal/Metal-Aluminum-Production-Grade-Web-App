import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { isStaleChunkError, reportClientError } from '../../api/errors';

interface Props {
  children: React.ReactNode;
  where: string; // which part of the app, for the report
  fullPage?: boolean;
}

interface State {
  error: Error | null;
}

const RELOAD_KEY = 'reloaded-for-new-version-at';
const RELOAD_GAP_MS = 30_000; // at most one automatic reload per 30 s: never a reload loop

/**
 * A crash shows a friendly page instead of a blank screen, and is reported to the server.
 * After a deploy, an open tab may ask for screen files that no longer exist: that case
 * reloads once to pick up the new version.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isStaleChunkError(error)) {
      let recentlyReloaded = true; // without storage, don't risk a loop
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
        recentlyReloaded = Date.now() - last < RELOAD_GAP_MS;
        if (!recentlyReloaded) sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        // storage unavailable: show the message instead
      }
      if (!recentlyReloaded) {
        window.location.reload();
        return;
      }
    }
    reportClientError(error, { where: this.props.where, componentStack: info.componentStack ?? undefined });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const stale = isStaleChunkError(this.state.error);
    return (
      <div
        role="alert"
        className="glass-panel"
        style={{ padding: '2rem', margin: this.props.fullPage ? '10vh auto' : '0', maxWidth: '560px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'center' }}
      >
        <AlertTriangle size={36} color="#fbbf24" />
        <h1 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>{stale ? 'A new version is available' : 'Something went wrong on this screen'}</h1>
        <p className="form-hint" style={{ margin: 0 }}>
          {stale
            ? 'The app was updated while this page was open. Reload to continue.'
            : 'Nothing you entered before this point is lost. The problem has been reported. Try again, or go back to the dashboard.'}
        </p>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className="btn btn-primary" onClick={() => (stale ? window.location.reload() : this.setState({ error: null }))}>
            <RefreshCw size={16} /> {stale ? 'Reload' : 'Try again'}
          </button>
          <a className="btn btn-secondary" href="/">Go to the dashboard</a>
        </div>
      </div>
    );
  }
}
