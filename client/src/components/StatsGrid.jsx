import { formatDate, formatFullNumber, formatNumber } from '../utils/format.js';

export default function StatsGrid({ repo }) {
  const stats = [
    { label: 'Stars', value: formatNumber(repo.stars), title: formatFullNumber(repo.stars) },
    { label: 'Forks', value: formatNumber(repo.forks), title: formatFullNumber(repo.forks) },
    { label: 'Watchers', value: formatNumber(repo.watchers), title: formatFullNumber(repo.watchers) },
    { label: 'Open issues & PRs', value: formatNumber(repo.openIssues), title: formatFullNumber(repo.openIssues) },
    { label: 'Main language', value: repo.language || '—' },
    { label: 'Default branch', value: repo.defaultBranch || '—', mono: true },
    { label: 'License', value: repo.license?.name || 'None' },
    { label: 'Last push', value: formatDate(repo.pushedAt) },
  ];
  return (
    <dl className="stats-grid">
      {stats.map((s) => (
        <div key={s.label} className="stat">
          <dt>{s.label}</dt>
          <dd className={s.mono ? 'mono' : undefined} title={s.title}>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}
