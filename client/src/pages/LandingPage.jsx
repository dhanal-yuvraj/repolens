import { Link } from 'react-router-dom';
import RepoSearchForm from '../components/RepoSearchForm.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

const EXAMPLES = ['facebook/react', 'expressjs/express', 'vitejs/vite', 'sindresorhus/is'];

const FEATURES = [
  { title: 'Repository overview', text: 'Stars, forks, watchers, issues, license, default branch and key dates at a glance.' },
  { title: 'Language breakdown', text: "GitHub's byte-level language data shown as a readable proportion chart." },
  { title: 'Structure explorer', text: 'Browse the full file tree with expandable folders and path search — no code is downloaded or run.' },
  { title: 'People & activity', text: 'Top contributors, recent commits and a commit-activity chart from real history.' },
  { title: 'Safe README rendering', text: 'README Markdown rendered with a strict sanitizer, so repository content cannot run scripts.' },
  { title: 'AI explanations', text: 'Optional Gemini summaries of purpose, stack, structure and improvement ideas.' },
];

export default function LandingPage() {
  useDocumentTitle('');
  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <p className="eyebrow">GitHub repository analyzer</p>
          <h1>Understand a codebase before you clone it.</h1>
          <p className="hero-sub">
            Paste a public GitHub repository URL. RepoLens pulls its metadata, structure, languages, contributors,
            commits and README into one readable report — with optional AI explanations.
          </p>
          <RepoSearchForm autoFocus />
          <div className="examples">
            <span className="muted">Try:</span>
            {EXAMPLES.map((full) => (
              <Link key={full} to={`/repo/${full}`} className="example-link mono">{full}</Link>
            ))}
          </div>
        </div>
      </section>

      <section className="container section">
        <h2 className="section-title">How it works</h2>
        <ol className="steps">
          <li><span className="step-num">1</span><div><strong>Paste a URL</strong><p>Any public repository on github.com. No account needed.</p></div></li>
          <li><span className="step-num">2</span><div><strong>RepoLens queries GitHub</strong><p>The server calls the official GitHub REST API and caches results to stay within rate limits.</p></div></li>
          <li><span className="step-num">3</span><div><strong>Read the report</strong><p>Explore stats, files, people and docs. Sign in to save repositories and keep a history.</p></div></li>
        </ol>
      </section>

      <section className="container section">
        <h2 className="section-title">What you get</h2>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className="feature">
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
