import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import RepoSearchForm from '../components/RepoSearchForm.jsx';
import RepoListItem from '../components/RepoListItem.jsx';
import { EmptyState, ErrorState, Spinner } from '../components/States.jsx';
import { formatDate, timeAgo } from '../utils/format.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export default function DashboardPage() {
  const { user } = useAuth();
  useDocumentTitle('Dashboard');
  const [state, setState] = useState({ loading: true, error: null, stats: null, saved: [], history: [] });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const [me, saved, history] = await Promise.all([api.me(), api.listSaved(1, 5), api.listHistory(1, 5)]);
      setState({ loading: false, error: null, stats: me.data.stats, saved: saved.data.items, history: history.data.items });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="container page">
      <section className="profile-card">
        <div>
          <h1 className="page-title">Hi, {user.username}</h1>
          <p className="muted">{user.email} · member since {formatDate(user.createdAt)}</p>
        </div>
        {state.stats && (
          <dl className="profile-stats">
            <div><dt>Saved</dt><dd>{state.stats.savedCount}</dd></div>
            <div><dt>Analyzed</dt><dd>{state.stats.historyCount}</dd></div>
          </dl>
        )}
      </section>

      <section className="panel">
        <div className="panel-body"><RepoSearchForm size="md" /></div>
      </section>

      {state.loading && <div className="page-center"><Spinner /></div>}
      {state.error && <ErrorState error={state.error} onRetry={load} />}
      {!state.loading && !state.error && (
        <div className="dashboard-grid">
          <section className="panel">
            <header className="panel-header"><h2>Recently saved</h2><Link to="/saved">View all</Link></header>
            <div className="panel-body">
              {state.saved.length === 0 ? (
                <EmptyState title="No saved repositories">Save a repository from its analysis page.</EmptyState>
              ) : (
                <ul className="repo-list compact">
                  {state.saved.map((i) => <RepoListItem key={i.id} item={i} meta={<span>Saved {formatDate(i.savedAt)}</span>} />)}
                </ul>
              )}
            </div>
          </section>
          <section className="panel">
            <header className="panel-header"><h2>Recent analyses</h2><Link to="/history">View all</Link></header>
            <div className="panel-body">
              {state.history.length === 0 ? (
                <EmptyState title="No analyses yet">Analyze a repository while signed in to build your history.</EmptyState>
              ) : (
                <ul className="repo-list compact">
                  {state.history.map((i) => <RepoListItem key={i.id} item={i} meta={<span>{timeAgo(i.lastAnalyzedAt)}</span>} />)}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
