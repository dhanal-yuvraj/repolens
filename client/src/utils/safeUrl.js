/** Allow only http(s), mailto and in-page anchors; resolve relative URLs via `resolveUrl`. */
export function safeUrl(url, resolveUrl, key) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('#')) return trimmed;
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) return ''; // javascript:, data:, vbscript:, protocol-relative...
  return resolveUrl ? resolveUrl(trimmed, key) : '';
}
