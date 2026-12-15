import { formatBytes, paletteColor } from '../utils/format.js';
import { EmptyState } from './States.jsx';

const MAX_SEGMENTS = 8;

export default function LanguageBreakdown({ languages }) {
  if (!languages) return <EmptyState title="Language data unavailable">GitHub did not return language information.</EmptyState>;
  if (languages.length === 0) return <EmptyState title="No languages detected">GitHub found no recognised source code in this repository.</EmptyState>;

  // Group the long tail into "Other" so the bar stays readable.
  const shown = languages.slice(0, MAX_SEGMENTS);
  const rest = languages.slice(MAX_SEGMENTS);
  const rows = rest.length
    ? [...shown, { name: `Other (${rest.length})`, bytes: rest.reduce((s, l) => s + l.bytes, 0), percent: Math.round(rest.reduce((s, l) => s + l.percent, 0) * 100) / 100 }]
    : shown;

  return (
    <div className="languages">
      <div className="lang-bar" role="img" aria-label={rows.map((r) => `${r.name} ${r.percent}%`).join(', ')}>
        {rows.map((r, i) => (
          <span key={r.name} style={{ width: `${Math.max(r.percent, 0.5)}%`, background: paletteColor(i) }} title={`${r.name}: ${r.percent}%`} />
        ))}
      </div>
      <table className="data-table lang-table">
        <thead>
          <tr>
            <th scope="col">Language</th>
            <th scope="col" className="num">Share</th>
            <th scope="col" className="num">Size</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.name}>
              <td>
                <span className="dot" style={{ background: paletteColor(i) }} aria-hidden="true" />
                {r.name}
              </td>
              <td className="num">{r.percent.toFixed(1)}%</td>
              <td className="num muted">{formatBytes(r.bytes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        GitHub measures languages by bytes of code in each file type. This reflects code volume, not development effort.
      </p>
    </div>
  );
}
