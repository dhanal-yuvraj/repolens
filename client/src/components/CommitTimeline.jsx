import { formatDate, timeAgo } from '../utils/format.js';
import { EmptyState } from './States.jsx';

export default function CommitTimeline({ commits, limit }) {
  if (!commits) return <EmptyState title="Commits unavailable">GitHub did not return commit data.</EmptyState>;
  if (commits.length === 0) return <EmptyState title="No commits">This repository has no commits on its default branch.</EmptyState>;
  const list = limit ? commits.slice(0, limit) : commits;

  return (
    <ol className="commits">
      {list.map((c) => (
        <li key={c.sha || c.title}>
          {c.authorAvatarUrl ? <img src={c.authorAvatarUrl} alt="" width="24" height="24" loading="lazy" referrerPolicy="no-referrer" /> : <span className="avatar-placeholder sm" aria-hidden="true" />}
          <div className="commit-main">
            <p className="commit-title">{c.title || '(no message)'}</p>
            <p className="commit-meta">
              <span>{c.authorLogin || c.authorName || 'unknown'}</span>
              <span title={formatDate(c.date)}>committed {timeAgo(c.date)}</span>
            </p>
          </div>
          {c.htmlUrl ? (
            <a className="sha" href={c.htmlUrl} target="_blank" rel="noopener noreferrer" aria-label={`Commit ${c.shortSha} on GitHub`}>{c.shortSha}</a>
          ) : (
            <span className="sha">{c.shortSha || '—'}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
