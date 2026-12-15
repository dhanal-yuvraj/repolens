import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { usePagedList } from '../hooks/usePagedList.js';
import RepoListItem from '../components/RepoListItem.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Spinner } from '../components/States.jsx';
import { timeAgo } from '../utils/format.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export default function HistoryPage() {
  useDocumentTitle('Analysis history');
  const fetchPage = useCallback((page) => api.listHistory(page, 10), []);
  const { loading, error, items, pagination, setPage, reload } = usePagedList(fetchPage);
  const [actionError, setActionError] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  async function act(fn) {
    setActionError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setActionError(err);
    }
  }

  return (
    <div className="container page narrow">
      <div className="page-title-row">
        <h1 className="page-title">Analysis history</h1>
        {items.length > 0 && (
          confirmClear ? (
            <span className="confirm-inline">
              Clear all history?
              <button type="button" className="btn btn-danger btn-sm" onClick={() => { setConfirmClear(false); act(api.clearHistory); }}>Clear</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>Cancel</button>
            </span>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(true)}>Clear history</button>
          )
        )}
      </div>
      {actionError && <ErrorState error={actionError} compact />}
      {loading && items.length === 0 && <div className="page-center"><Spinner /></div>}
      {error && <ErrorState error={error} onRetry={reload} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState title="No history yet" action={<Link to="/" className="btn btn-primary btn-sm">Analyze a repository</Link>}>
          Repositories you analyze while signed in appear here.
        </EmptyState>
      )}
      {items.length > 0 && (
        <ul className="repo-list">
          {items.map((item) => (
            <RepoListItem
              key={item.id}
              item={item}
              removeLabel="Delete"
              onRemove={(i) => act(() => api.removeHistory(i.id))}
              meta={<span>Analyzed {timeAgo(item.lastAnalyzedAt)}{item.count > 1 ? ` · ${item.count} times` : ''}</span>}
            />
          ))}
        </ul>
      )}
      <Pagination pagination={pagination} onPage={setPage} />
    </div>
  );
}
