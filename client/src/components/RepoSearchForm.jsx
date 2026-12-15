import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { parseGithubUrl } from '../utils/repoUrl.js';

/** URL input that validates locally, then navigates to /repo/:owner/:repo (the page fetches data). */
export default function RepoSearchForm({ initialValue = '', size = 'lg', autoFocus = false }) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  function handleSubmit(event) {
    event.preventDefault();
    const result = parseGithubUrl(value);
    if (result.error) {
      setError(result.error);
      return;
    }
    setError('');
    navigate(`/repo/${encodeURIComponent(result.owner)}/${encodeURIComponent(result.repo)}`);
  }

  return (
    <form className={`search-form search-${size}`} onSubmit={handleSubmit} noValidate role="search">
      <label htmlFor="repo-url" className="sr-only">GitHub repository URL</label>
      <div className="search-row">
        <span className="search-prefix" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16"><path fill="currentColor" d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z" /></svg>
        </span>
        <input
          id="repo-url"
          name="url"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck="false"
          placeholder="https://github.com/owner/repository"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError('');
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'repo-url-error' : undefined}
          autoFocus={autoFocus}
          maxLength={300}
        />
        <button type="submit" className="btn btn-primary">Analyze repository</button>
      </div>
      {error && (
        <p id="repo-url-error" className="field-error" role="alert">{error}</p>
      )}
    </form>
  );
}
