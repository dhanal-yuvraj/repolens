import { formatDate, timeAgo } from '../utils/format.js';

export default function RepoHeader({ repo, meta, saveControl, onRefresh, refreshing }) {
  return (
    <section className="repo-header">
      <div className="repo-title-row">
        {repo.ownerAvatarUrl && (
          <img className="repo-avatar" src={repo.ownerAvatarUrl} alt="" width="56" height="56" referrerPolicy="no-referrer" />
        )}
        <div className="repo-title">
          <h1>
            <span className="muted">{repo.owner} /</span> {repo.name}
          </h1>
          <div className="repo-badges">
            <span className="badge">{repo.visibility}</span>
            {repo.archived && <span className="badge badge-warn">archived</span>}
            {repo.isFork && <span className="badge">fork</span>}
            {repo.isTemplate && <span className="badge">template</span>}
            {repo.license?.spdxId && repo.license.spdxId !== 'NOASSERTION' && <span className="badge">{repo.license.spdxId}</span>}
          </div>
        </div>
        <div className="repo-actions">
          {saveControl}
          <a className="btn btn-secondary btn-sm" href={repo.htmlUrl} target="_blank" rel="noopener noreferrer">
            View on GitHub ↗
          </a>
        </div>
      </div>
      {repo.description ? <p className="repo-description">{repo.description}</p> : <p className="repo-description muted">No description provided.</p>}
      {repo.topics?.length > 0 && (
        <ul className="topics" aria-label="Topics">
          {repo.topics.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      <div className="repo-meta-line">
        {repo.homepage && (
          <a href={repo.homepage} target="_blank" rel="noopener noreferrer nofollow">{repo.homepage.replace(/^https?:\/\//, '')}</a>
        )}
        <span>Created {formatDate(repo.createdAt)}</span>
        <span>Updated {timeAgo(repo.pushedAt || repo.updatedAt)}</span>
        {meta && (
          <span className={meta.stale ? 'text-warn' : 'muted'} title={`Fetched ${new Date(meta.fetchedAt).toLocaleString()}`}>
            {meta.stale ? 'Cached data (may be outdated)' : meta.cached ? `Cached ${timeAgo(meta.fetchedAt)}` : 'Fetched just now'}
          </span>
        )}
        {onRefresh && (
          <button type="button" className="link-button" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </div>
    </section>
  );
}
