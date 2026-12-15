import { describeError } from '../api/client.js';

export function Spinner({ label = 'Loading' }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function ErrorState({ error, onRetry, compact = false }) {
  const { title, message, kind } = describeError(error);
  return (
    <div className={`state state-error ${kind ? `state-${kind}` : ''} ${compact ? 'state-compact' : ''}`} role="alert">
      <strong className="state-title">{title}</strong>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Try again</button>
      )}
    </div>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="state state-empty">
      <strong className="state-title">{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function AnalysisSkeleton() {
  return (
    <div className="skeleton-page" aria-busy="true" aria-label="Loading repository analysis">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-grid">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton skeleton-card" />)}
      </div>
      <div className="skeleton skeleton-block" />
    </div>
  );
}
