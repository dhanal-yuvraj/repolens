import { useState } from 'react';
import { timeAgo } from '../utils/format.js';
import { EmptyState } from './States.jsx';

/** Bar chart of commits from the sampled recent commit history (weekly or monthly). */
export default function ActivityChart({ activity }) {
  // Quiet repositories: start on the monthly view so the chart is not empty.
  const [mode, setMode] = useState(activity && activity.commitsInWindow === 0 ? 'months' : 'weeks');
  if (!activity) return <EmptyState title="Activity unavailable">Commit history could not be loaded.</EmptyState>;
  if (activity.sampleSize === 0) return <EmptyState title="No commits yet">This repository has no commit history on its default branch.</EmptyState>;

  const buckets = mode === 'weeks'
    ? activity.weeks.map((w) => ({ key: w.weekStart, label: new Date(w.weekStart).toLocaleDateString('en', { month: 'short', day: 'numeric' }), value: w.commits }))
    : activity.months.map((m) => ({ key: m.month, label: new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }), value: m.commits }));
  const max = Math.max(1, ...buckets.map((b) => b.value));
  const total = buckets.reduce((s, b) => s + b.value, 0);

  return (
    <div className="activity">
      <div className="activity-head">
        <div className="segmented" role="group" aria-label="Activity period">
          <button type="button" aria-pressed={mode === 'weeks'} onClick={() => setMode('weeks')}>12 weeks</button>
          <button type="button" aria-pressed={mode === 'months'} onClick={() => setMode('months')}>12 months</button>
        </div>
        <span className="muted">{total} commit{total === 1 ? '' : 's'} in period (from sample)</span>
      </div>
      <div className="bar-chart" role="img" aria-label={`Commits per ${mode === 'weeks' ? 'week' : 'month'}: ${buckets.map((b) => `${b.label} ${b.value}`).join(', ')}`}>
        {buckets.map((b) => (
          <div key={b.key} className="bar-col" title={`${b.label}: ${b.value} commit${b.value === 1 ? '' : 's'}`}>
            <span className="bar-value">{b.value || ''}</span>
            <div className="bar" style={{ height: `${(b.value / max) * 100}%` }} />
            <span className="bar-label">{b.label}</span>
          </div>
        ))}
      </div>
      <ul className="activity-facts">
        <li><strong>{activity.newestCommitAt ? timeAgo(activity.newestCommitAt) : '—'}</strong><span>latest commit</span></li>
        <li><strong>{activity.uniqueAuthorsInSample}</strong><span>authors in sample</span></li>
        <li><strong>{activity.sampleSize}</strong><span>commits sampled</span></li>
      </ul>
      <p className="note">
        Based on the {activity.sampleLimit} most recent commits on the default branch
        {activity.sampleSize >= activity.sampleLimit && activity.oldestCommitInSampleAt ? ` (back to ${new Date(activity.oldestCommitInSampleAt).toLocaleDateString('en')})` : ''}.
        Older activity is not shown.
      </p>
    </div>
  );
}
