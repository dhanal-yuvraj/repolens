import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import Markdown from './Markdown.jsx';
import { ErrorState, Spinner } from './States.jsx';
import { timeAgo } from '../utils/format.js';

export default function AiAssistantPanel({ owner, repo }) {
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [active, setActive] = useState(null);
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api.aiStatus()
      .then((res) => !cancelled && setStatus(res.data))
      .catch((err) => !cancelled && setStatusError(err));
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(action) {
    setActive(action);
    setError(null);
    if (results[action]) return;
    setLoading(true);
    try {
      const res = await api.aiInsight(owner, repo, action);
      setResults((prev) => ({ ...prev, [action]: res.data }));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  if (statusError) return <ErrorState error={statusError} compact />;
  if (!status) return <div className="page-center"><Spinner label="Loading AI status" /></div>;

  if (!status.configured) {
    return (
      <div className="state state-config">
        <strong className="state-title">AI assistant is not configured</strong>
        <p>
          The server administrator has not set a <code>GEMINI_API_KEY</code>. Everything else in RepoLens works without it.
        </p>
      </div>
    );
  }

  const result = active ? results[active] : null;

  return (
    <div className="ai-panel">
      <p className="ai-intro">
        Ask Gemini to explain this repository. Answers are generated from the repository&apos;s public metadata, file tree,
        recent commit titles and README.
      </p>
      <div className="ai-actions" role="group" aria-label="AI actions">
        {status.actions.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`btn btn-sm ${active === a.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => run(a.id)}
            disabled={loading}
            aria-pressed={active === a.id}
          >
            {a.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="ai-loading" aria-live="polite">
          <Spinner label="Generating" /> Generating with {status.model}…
        </div>
      )}
      {error && !loading && <ErrorState error={error} onRetry={() => run(active)} compact />}
      {result && !loading && (
        <section className="ai-result" aria-live="polite">
          <p className="ai-disclaimer">
            <strong>AI-generated.</strong> {result.disclaimer}
          </p>
          <div className="markdown-body">
            <Markdown restricted>{result.content}</Markdown>
          </div>
          <p className="note">
            {result.model} · {result.cached ? `cached ${timeAgo(result.generatedAt)}` : 'generated just now'}
            {result.truncated ? ' · response was cut short' : ''}
          </p>
        </section>
      )}
      {!active && !loading && <p className="muted">Choose an action above to get started.</p>}
    </div>
  );
}
