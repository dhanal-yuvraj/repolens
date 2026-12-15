// Client-side mirror of the server's URL validation, for instant feedback.
// The server re-validates everything; this is only a UX convenience.
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function parseGithubUrl(input) {
  const value = (input || '').trim();
  if (!value) return { error: 'Enter a GitHub repository URL.' };
  if (value.length > 300) return { error: 'That URL is too long.' };
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  } catch {
    return { error: 'That does not look like a valid URL.' };
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { error: 'Only https://github.com URLs are supported.' };
  if (!['github.com', 'www.github.com'].includes(url.hostname.toLowerCase()) || url.username || url.port) {
    return { error: 'Only github.com repository URLs are supported.' };
  }
  const [owner, rawRepo] = url.pathname.split('/').filter(Boolean);
  if (!owner || !rawRepo) return { error: 'The URL must include an owner and repository, e.g. github.com/facebook/react.' };
  const repo = rawRepo.replace(/\.git$/i, '');
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') {
    return { error: 'The owner or repository name is not valid.' };
  }
  return { owner, repo };
}
