import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import RepoHeader from '../components/RepoHeader.jsx';
import StatsGrid from '../components/StatsGrid.jsx';
import LanguageBreakdown from '../components/LanguageBreakdown.jsx';
import ActivityChart from '../components/ActivityChart.jsx';
import ContributorsList from '../components/ContributorsList.jsx';
import CommitTimeline from '../components/CommitTimeline.jsx';
import RepoTree from '../components/RepoTree.jsx';
import ReadmeViewer from '../components/ReadmeViewer.jsx';
import AiAssistantPanel from '../components/AiAssistantPanel.jsx';
import SaveButton from '../components/SaveButton.jsx';
import RepoSearchForm from '../components/RepoSearchForm.jsx';
import { AnalysisSkeleton, ErrorState } from '../components/States.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'files', label: 'Files' },
  { id: 'commits', label: 'Commits' },
  { id: 'contributors', label: 'Contributors' },
  { id: 'readme', label: 'README' },
  { id: 'ai', label: 'AI assistant' },
];

function SectionUnavailable({ name }) {
  return <p className="muted section-unavailable" role="status">The {name} could not be loaded from GitHub right now. Try refreshing in a minute.</p>;
}

function Panel({ title, children, action }) {
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>{title}</h2>
        {action}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export default function AnalysisPage() {
  const { owner, repo } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'overview';
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef(null);
  useDocumentTitle(`${owner}/${repo}`);

  // Every load aborts the previous in-flight one, so a slow initial request can
  // never overwrite the result of a newer refresh (or of another repository).
  const load = useCallback(
    async ({ refresh = false } = {}) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const { signal } = controller;
      if (refresh) setRefreshing(true);
      else setState({ status: 'loading', data: null, error: null });
      try {
        const res = await api.analyzeRepo(owner, repo, { refresh, signal });
        if (signal.aborted) return;
        setState({ status: 'success', data: res.data, error: null });
      } catch (err) {
        if (err.name === 'AbortError' || signal.aborted) return;
        // On a failed manual refresh keep showing the previous data.
        setState((prev) => (refresh && prev.data ? { ...prev, error: err } : { status: 'error', data: null, error: err }));
      } finally {
        if (controllerRef.current === controller) setRefreshing(false);
      }
    },
    [owner, repo],
  );

  useEffect(() => {
    load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const selectTab = (id) => setSearchParams(id === 'overview' ? {} : { tab: id }, { replace: true });

  if (state.status === 'loading') {
    return (
      <div className="container page">
        <p className="loading-label" aria-live="polite">Analyzing <span className="mono">{owner}/{repo}</span>…</p>
        <AnalysisSkeleton />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="container page">
        <ErrorState error={state.error} onRetry={() => load()} />
        <div className="error-search">
          <p className="muted">Analyze a different repository:</p>
          <RepoSearchForm size="md" />
        </div>
      </div>
    );
  }

  const d = state.data;
  const r = d.repository;
  const warnings = d.warnings || [];
  const failed = new Set(warnings.filter((w) => !w.servedFromCache).map((w) => w.section));
  const fromCache = warnings.filter((w) => w.servedFromCache).map((w) => w.section);

  return (
    <div className="container page analysis">
      <RepoHeader
        repo={r}
        meta={d.meta}
        saveControl={<SaveButton owner={r.owner} repo={r.name} />}
        onRefresh={() => load({ refresh: true })}
        refreshing={refreshing}
      />

      {d.meta?.stale && <p className="notice notice-warn" role="status">{d.meta.staleMessage}</p>}
      {state.error && <ErrorState error={state.error} compact />}
      {failed.size > 0 && (
        <p className="notice" role="status">
          Some sections could not be loaded: {[...failed].join(', ')}. They will be retried shortly.
        </p>
      )}
      {fromCache.length > 0 && (
        <p className="notice" role="status">
          GitHub did not return fresh data for: {fromCache.join(', ')}. Showing the previous snapshot for those sections.
        </p>
      )}
      {d.meta?.githubRateLimit && d.meta.githubRateLimit.remaining < 10 && (
        <p className="notice notice-warn">
          GitHub API quota is low ({d.meta.githubRateLimit.remaining} requests left until{' '}
          {new Date(d.meta.githubRateLimit.resetAt).toLocaleTimeString()}). Cached results will still load.
        </p>
      )}

      <StatsGrid repo={r} />

      <div className="tabs" role="tablist" aria-label="Analysis sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={tab === t.id ? 'active' : ''}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-panel">
        {tab === 'overview' && (
          <div className="overview-grid">
            <Panel title="Languages">{failed.has('languages') ? <SectionUnavailable name="language breakdown" /> : <LanguageBreakdown languages={d.languages} />}</Panel>
            <Panel title="Commit activity">{failed.has('commits') ? <SectionUnavailable name="commit activity" /> : <ActivityChart key={d.meta?.fetchedAt} activity={d.activity} />}</Panel>
            <Panel title="Top contributors" action={<button type="button" className="link-button" onClick={() => selectTab('contributors')}>View all</button>}>
              {failed.has('contributors') ? <SectionUnavailable name="contributor list" /> : <ContributorsList contributors={d.contributors} note={d.contributorsNote} limit={6} />}
            </Panel>
            <Panel title="Latest commits" action={<button type="button" className="link-button" onClick={() => selectTab('commits')}>View all</button>}>
              {failed.has('commits') ? <SectionUnavailable name="commit history" /> : <CommitTimeline commits={d.commits} limit={5} />}
            </Panel>
          </div>
        )}
        {tab === 'files' && <Panel title="Repository structure">{failed.has('tree') ? <SectionUnavailable name="file tree" /> : <RepoTree tree={d.tree} repo={r} />}</Panel>}
        {tab === 'commits' && <Panel title={`Recent commits on ${r.defaultBranch}`}>{failed.has('commits') ? <SectionUnavailable name="commit history" /> : <CommitTimeline commits={d.commits} />}</Panel>}
        {tab === 'contributors' && <Panel title="Contributors">{failed.has('contributors') ? <SectionUnavailable name="contributor list" /> : <ContributorsList contributors={d.contributors} note={d.contributorsNote} />}</Panel>}
        {tab === 'readme' && (failed.has('readme') ? <Panel title="README"><SectionUnavailable name="README" /></Panel> : <ReadmeViewer readme={d.readme} repo={r} />)}
        {tab === 'ai' && <Panel title="AI assistant"><AiAssistantPanel owner={r.owner} repo={r.name} /></Panel>}
      </div>

      <p className="back-link"><Link to="/">← Analyze another repository</Link></p>
    </div>
  );
}
