import Markdown from './Markdown.jsx';
import { EmptyState } from './States.jsx';
import { encodePath, resolveRelative } from '../utils/readme.js';

export default function ReadmeViewer({ readme, repo }) {
  if (!readme) {
    return <EmptyState title="No README found">This repository does not have a README file in its default branch.</EmptyState>;
  }

  const owner = encodeURIComponent(repo.owner);
  const name = encodeURIComponent(repo.name);
  const branch = encodePath(repo.defaultBranch || 'HEAD');

  const resolveUrl = (url, key) => {
    const path = encodePath(resolveRelative(readme.path || 'README.md', url));
    if (!path) return '';
    return key === 'src'
      ? `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${path}`
      : `https://github.com/${owner}/${name}/blob/${branch}/${path}`;
  };

  return (
    <article className="readme markdown-body" aria-label="README">
      <header className="readme-header">
        <span className="mono">{readme.path}</span>
        {readme.truncated && <span className="badge badge-warn">truncated (large file)</span>}
      </header>
      <div className="readme-content">
        <Markdown allowHtml resolveUrl={resolveUrl}>{readme.content}</Markdown>
      </div>
    </article>
  );
}
