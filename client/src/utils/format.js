const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en');

export const formatNumber = (n) => (Number.isFinite(n) ? (n >= 10000 ? compact.format(n) : full.format(n)) : '—');
export const formatFullNumber = (n) => (Number.isFinite(n) ? full.format(n) : '—');

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function timeAgo(iso, now = Date.now()) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const sec = Math.round((now - t) / 1000);
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, s] of units) {
    if (Math.abs(sec) >= s) {
      const v = Math.floor(sec / s);
      return `${v} ${unit}${v === 1 ? '' : 's'} ago`;
    }
  }
  return 'just now';
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

// Neutral categorical palette for language bars (distinguishable, not brand colours).
const PALETTE = ['#2f7d5b', '#3b6fb6', '#c0812d', '#8a4fa3', '#c4504a', '#2b8a9a', '#7a8a2e', '#b5577f', '#5d6b7a', '#9c6b3f'];
export const paletteColor = (i) => PALETTE[i % PALETTE.length];
