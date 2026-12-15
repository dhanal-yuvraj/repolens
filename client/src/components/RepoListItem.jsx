import { Link } from 'react-router-dom';
import { formatNumber } from '../utils/format.js';

export default function RepoListItem({ item, meta, onRemove, removeLabel = 'Remove' }) {
  return (
    <li className="repo-list-item">
      <div className="repo-list-main">
        <Link to={`/repo/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.name)}`} className="repo-list-name">
          {item.fullName}
        </Link>
        {item.description && <p className="muted">{item.description}</p>}
        <p className="repo-list-meta">
          {item.language && <span>{item.language}</span>}
          <span>★ {formatNumber(item.stars)}</span>
          {meta}
        </p>
      </div>
      {onRemove && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRemove(item)} aria-label={`${removeLabel} ${item.fullName}`}>
          {removeLabel}
        </button>
      )}
    </li>
  );
}
