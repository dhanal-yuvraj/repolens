import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { usePagedList } from '../hooks/usePagedList.js';
import RepoListItem from '../components/RepoListItem.jsx';
import Pagination from '../components/Pagination.jsx';
import { EmptyState, ErrorState, Spinner } from '../components/States.jsx';
import { formatDate } from '../utils/format.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export default function SavedPage() {
  useDocumentTitle('Saved repositories');
  const fetchPage = useCallback((page) => api.listSaved(page, 10), []);
  const { loading, error, items, pagination, setPage, reload } = usePagedList(fetchPage);
  const [actionError, setActionError] = useState(null);

  async function remove(item) {
    setActionError(null);
    try {
      await api.removeSaved(item.id);
      await reload();
    } catch (err) {
      setActionError(err);
    }
  }

  return (
    <div className="container page narrow">
      <h1 className="page-title">Saved repositories</h1>
      {actionError && <ErrorState error={actionError} compact />}
      {loading && items.length === 0 && <div className="page-center"><Spinner /></div>}
      {error && <ErrorState error={error} onRetry={reload} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState title="Nothing saved yet" action={<Link to="/" className="btn btn-primary btn-sm">Analyze a repository</Link>}>
          Use the Save button on any analysis to keep it here.
        </EmptyState>
      )}
      {items.length > 0 && (
        <ul className="repo-list">
          {items.map((item) => (
            <RepoListItem key={item.id} item={item} onRemove={remove} meta={<span>Saved {formatDate(item.savedAt)}</span>} />
          ))}
        </ul>
      )}
      <Pagination pagination={pagination} onPage={setPage} />
    </div>
  );
}
