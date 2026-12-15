/** Turn GitHub's flat path list into a nested, sorted tree (folders first). */
export function buildTree(entries) {
  const root = { name: '', path: '', type: 'dir', children: new Map() };
  for (const entry of entries) {
    const parts = entry.path.split('/');
    let node = root;
    parts.forEach((part, i) => {
      const isLast = i === parts.length - 1;
      if (!node.children.has(part)) {
        node.children.set(part, {
          name: part,
          path: parts.slice(0, i + 1).join('/'),
          type: isLast ? entry.type : 'dir',
          size: isLast ? entry.size : null,
          children: new Map(),
        });
      }
      node = node.children.get(part);
    });
  }
  return root;
}
