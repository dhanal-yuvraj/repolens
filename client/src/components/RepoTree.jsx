import { useMemo, useState } from 'react';
import { formatBytes } from '../utils/format.js';
import { EmptyState } from './States.jsx';
import { buildTree } from '../utils/tree.js';

function sortedChildren(node) {
  return [...node.children.values()].sort((a, b) => {
    const da = a.type === 'dir' ? 0 : 1;
    const db = b.type === 'dir' ? 0 : 1;
    return da - db || a.name.localeCompare(b.name);
  });
}

function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

const githubPath = (path) => path.split('/').map(encodeURIComponent).join('/');

function TreeNode({ node, depth, expanded, toggle, linkFor }) {
  const isDir = node.type === 'dir';
  const isOpen = expanded.has(node.path);
  const ext = extensionOf(node.name);
  const href = linkFor(isDir ? 'tree' : 'blob', node.path);

  return (
    <li>
      <div className="tree-row" style={{ paddingLeft: `${depth * 16 + 8}px` }}>
        {isDir ? (
          <button type="button" className="tree-toggle" onClick={() => toggle(node.path)} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${node.path}`}>
            <span className={`chevron ${isOpen ? 'open' : ''}`} aria-hidden="true">▸</span>
            <span className="icon-folder" aria-hidden="true" />
            <span className="tree-name">{node.name}</span>
          </button>
        ) : (
          <span className="tree-file">
            <span className="chevron-spacer" aria-hidden="true" />
            <span className={node.type === 'submodule' ? 'icon-submodule' : 'icon-file'} aria-hidden="true" />
            <span className="tree-name">{node.name}</span>
            {ext && <span className="ext">.{ext}</span>}
          </span>
        )}
        <span className="tree-meta">
          {node.type === 'file' && node.size != null && <span className="muted">{formatBytes(node.size)}</span>}
          <a href={href} target="_blank" rel="noopener noreferrer" className="tree-link" aria-label={`Open ${node.path} on GitHub`}>↗</a>
        </span>
      </div>
      {isDir && isOpen && node.children.size > 0 && (
        <ul>
          {sortedChildren(node).map((child) => (
            <TreeNode key={child.path} node={child} depth={depth + 1} expanded={expanded} toggle={toggle} linkFor={linkFor} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function RepoTree({ tree, repo }) {
  const [expanded, setExpanded] = useState(() => new Set());
  const [filter, setFilter] = useState('');
  const root = useMemo(() => (tree ? buildTree(tree.entries) : null), [tree]);

  const matches = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q || !tree) return null;
    return tree.entries.filter((e) => e.path.toLowerCase().includes(q)).slice(0, 200);
  }, [filter, tree]);

  if (!tree) return <EmptyState title="File tree unavailable">The repository may be empty, or GitHub did not return its tree.</EmptyState>;

  const toggle = (path) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  // Links use the default branch so they match the tree that was fetched.
  const repoBase = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const linkFor = (kind, path) => `${repoBase}/${kind}/${githubPath(repo.defaultBranch)}/${githubPath(path)}`;

  return (
    <div className="repo-tree">
      <div className="tree-toolbar">
        <input
          type="search"
          placeholder="Filter files by path…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filter files"
          maxLength={200}
        />
        <span className="muted">
          {tree.fileCount.toLocaleString()} files · {tree.dirCount.toLocaleString()} folders
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(new Set())}>Collapse all</button>
      </div>

      {(tree.truncatedByGithub || tree.truncatedByRepoLens) && (
        <p className="notice notice-warn">
          {tree.truncatedByGithub
            ? 'This repository is very large; GitHub returned only part of its file tree.'
            : `Showing the first ${tree.entries.length.toLocaleString()} of ${tree.totalEntries.toLocaleString()} entries.`}
        </p>
      )}

      {tree.topExtensions.length > 0 && (
        <ul className="ext-summary" aria-label="Most common file types">
          {tree.topExtensions.map((e) => (
            <li key={e.ext}><span className="mono">{e.ext === '(none)' ? 'no ext' : `.${e.ext}`}</span> {e.count}</li>
          ))}
        </ul>
      )}

      {matches ? (
        <ul className="tree-search-results">
          {matches.length === 0 && <li className="muted">No paths match “{filter}”.</li>}
          {matches.map((m) => (
            <li key={m.path}>
              <span className={m.type === 'dir' ? 'icon-folder' : 'icon-file'} aria-hidden="true" />
              <a href={linkFor(m.type === 'dir' ? 'tree' : 'blob', m.path)} target="_blank" rel="noopener noreferrer" className="mono">{m.path}</a>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="tree" aria-label="Repository files">
          {sortedChildren(root).map((child) => (
            <TreeNode key={child.path} node={child} depth={0} expanded={expanded} toggle={toggle} linkFor={linkFor} />
          ))}
        </ul>
      )}
    </div>
  );
}
