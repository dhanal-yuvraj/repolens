import { formatFullNumber } from '../utils/format.js';
import { EmptyState } from './States.jsx';

export default function ContributorsList({ contributors, note, limit }) {
  if (!contributors) return <EmptyState title="Contributors unavailable">GitHub did not return contributor data.</EmptyState>;
  if (contributors.length === 0) return <EmptyState title="No contributors listed">{note || 'This repository has no listed contributors.'}</EmptyState>;
  const list = limit ? contributors.slice(0, limit) : contributors;
  const max = Math.max(1, ...contributors.map((c) => c.contributions));

  return (
    <ol className="contributors">
      {list.map((c) => (
        <li key={c.login}>
          {c.avatarUrl ? <img src={c.avatarUrl} alt="" width="32" height="32" loading="lazy" referrerPolicy="no-referrer" /> : <span className="avatar-placeholder" aria-hidden="true" />}
          <div className="contrib-main">
            {c.htmlUrl ? (
              <a href={c.htmlUrl} target="_blank" rel="noopener noreferrer">{c.login}</a>
            ) : (
              <span>{c.login}</span>
            )}
            <div className="contrib-bar"><span style={{ width: `${(c.contributions / max) * 100}%` }} /></div>
          </div>
          <span className="contrib-count">{formatFullNumber(c.contributions)} <span className="muted">commits</span></span>
        </li>
      ))}
    </ol>
  );
}
