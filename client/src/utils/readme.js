export const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

/** Resolve a relative README URL against the README's folder (supports ./ and ../). */
export function resolveRelative(readmePath, target) {
  const base = readmePath.includes('/') ? readmePath.slice(0, readmePath.lastIndexOf('/') + 1) : '';
  const [pathPart] = target.split(/[?#]/);
  const joined = target.startsWith('/') ? pathPart.slice(1) : `${base}${pathPart}`;
  const out = [];
  for (const seg of joined.split('/')) {
    if (seg === '..') out.pop();
    else if (seg && seg !== '.') out.push(seg);
  }
  return out.join('/');
}
