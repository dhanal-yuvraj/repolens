'use strict';

const { AppError } = require('../utils/errors');
const { isValidOwner } = require('../validators/repoValidators');

const AVATAR_PREFIX = 'https://avatars.githubusercontent.com/';
const COMMITS_SAMPLE = 100;
const COMMITS_DISPLAYED = 30;
const CONTRIBUTORS_LIMIT = 30;
const ACTIVITY_WEEKS = 12;

const enc = encodeURIComponent;
const repoPath = (owner, repo) => `/repos/${enc(owner)}/${enc(repo)}`;

/** Only allow avatar URLs on GitHub's avatar CDN; anything else is dropped. */
function safeAvatar(url) {
  return typeof url === 'string' && url.startsWith(AVATAR_PREFIX) ? url : null;
}

const str = (value, max = 500) => (typeof value === 'string' ? value.slice(0, max) : null);
const num = (value) => (Number.isFinite(value) ? value : 0);

function normalizeRepo(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.full_name !== 'string' || !raw.owner) {
    throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'GitHub returned an unexpected repository response.');
  }
  const owner = str(raw.owner.login, 39);
  const name = str(raw.name, 100);
  return {
    owner,
    name,
    fullName: `${owner}/${name}`,
    description: str(raw.description, 1000),
    htmlUrl: `https://github.com/${enc(owner)}/${enc(name)}`,
    homepage: typeof raw.homepage === 'string' && /^https?:\/\//i.test(raw.homepage) ? raw.homepage.slice(0, 300) : null,
    ownerAvatarUrl: safeAvatar(raw.owner.avatar_url),
    ownerType: str(raw.owner.type, 20),
    stars: num(raw.stargazers_count),
    forks: num(raw.forks_count),
    // `watchers_count` mirrors stars on GitHub; `subscribers_count` is the real watcher count.
    watchers: num(raw.subscribers_count ?? raw.watchers_count),
    openIssues: num(raw.open_issues_count),
    language: str(raw.language, 60),
    defaultBranch: str(raw.default_branch, 255),
    createdAt: str(raw.created_at, 40),
    updatedAt: str(raw.updated_at, 40),
    pushedAt: str(raw.pushed_at, 40),
    sizeKb: num(raw.size),
    license: raw.license ? { name: str(raw.license.name, 120), spdxId: str(raw.license.spdx_id, 60) } : null,
    topics: Array.isArray(raw.topics) ? raw.topics.filter((t) => typeof t === 'string').slice(0, 20) : [],
    archived: Boolean(raw.archived),
    isFork: Boolean(raw.fork),
    isTemplate: Boolean(raw.is_template),
    hasIssues: Boolean(raw.has_issues),
    visibility: str(raw.visibility, 20) || (raw.private ? 'private' : 'public'),
    private: Boolean(raw.private),
  };
}

function normalizeLanguages(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const entries = Object.entries(raw).filter(([, bytes]) => Number.isFinite(bytes) && bytes > 0);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([name, bytes]) => ({
      name: name.slice(0, 60),
      bytes,
      percent: total ? Math.round((bytes / total) * 10000) / 100 : 0,
    }));
}

function normalizeContributors(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, CONTRIBUTORS_LIMIT).map((c) => {
    const login = str(c.login, 39);
    const isUser = login && isValidOwner(login.replace(/\[bot\]$/, ''));
    return {
      login: login || 'anonymous',
      avatarUrl: safeAvatar(c.avatar_url),
      htmlUrl: isUser && c.type !== 'Anonymous' ? `https://github.com/${enc(login)}` : null,
      contributions: num(c.contributions),
      type: str(c.type, 20),
    };
  });
}

function normalizeCommit(c, owner, repo) {
  const sha = typeof c.sha === 'string' && /^[0-9a-f]{40}$/i.test(c.sha) ? c.sha : null;
  const message = str(c.commit?.message, 2000) || '';
  return {
    sha,
    shortSha: sha ? sha.slice(0, 7) : null,
    title: message.split('\n')[0].slice(0, 200),
    message,
    authorName: str(c.commit?.author?.name, 100),
    authorLogin: str(c.author?.login, 39),
    authorAvatarUrl: safeAvatar(c.author?.avatar_url),
    date: str(c.commit?.author?.date, 40) || str(c.commit?.committer?.date, 40),
    htmlUrl: sha ? `https://github.com/${enc(owner)}/${enc(repo)}/commit/${sha}` : null,
  };
}

/** Weekly commit counts derived from the sampled recent commits (real data only). */
function buildActivity(commits, now = Date.now()) {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const weeks = Array.from({ length: ACTIVITY_WEEKS }, (_, i) => ({
    weekStart: new Date(now - (ACTIVITY_WEEKS - i) * weekMs).toISOString(),
    commits: 0,
  }));
  const authors = new Set();
  let newest = null;
  let oldest = null;

  for (const commit of commits) {
    if (!commit.date) continue;
    const t = new Date(commit.date).getTime();
    if (Number.isNaN(t)) continue;
    if (!newest || t > newest) newest = t;
    if (!oldest || t < oldest) oldest = t;
    authors.add(commit.authorLogin || commit.authorName || 'unknown');
    const weeksAgo = Math.floor((now - t) / weekMs);
    if (weeksAgo >= 0 && weeksAgo < ACTIVITY_WEEKS) weeks[ACTIVITY_WEEKS - 1 - weeksAgo].commits += 1;
  }

  // Calendar months (UTC), oldest first, covering the last 12 months.
  const ref = new Date(now);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - (11 - i), 1));
    return { month: d.toISOString().slice(0, 7), commits: 0 };
  });
  const monthIndex = new Map(months.map((m, i) => [m.month, i]));
  for (const commit of commits) {
    const key = commit.date ? String(commit.date).slice(0, 7) : null;
    if (monthIndex.has(key)) months[monthIndex.get(key)].commits += 1;
  }

  return {
    sampleSize: commits.length,
    months,
    sampleLimit: COMMITS_SAMPLE,
    weeks,
    commitsInWindow: weeks.reduce((s, w) => s + w.commits, 0),
    uniqueAuthorsInSample: authors.size,
    newestCommitAt: newest ? new Date(newest).toISOString() : null,
    oldestCommitInSampleAt: oldest ? new Date(oldest).toISOString() : null,
  };
}

function normalizeTree(raw, maxEntries) {
  if (!raw || !Array.isArray(raw.tree)) return null;
  const entries = [];
  let files = 0;
  let dirs = 0;
  const extensions = new Map();

  for (const item of raw.tree) {
    if (typeof item.path !== 'string' || item.path.length > 1000) continue;
    const type = item.type === 'tree' ? 'dir' : item.type === 'commit' ? 'submodule' : 'file';
    if (type === 'dir') dirs += 1;
    if (type === 'file') {
      files += 1;
      const base = item.path.split('/').pop();
      const dot = base.lastIndexOf('.');
      const ext = dot > 0 ? base.slice(dot + 1).toLowerCase().slice(0, 15) : '(none)';
      extensions.set(ext, (extensions.get(ext) || 0) + 1);
    }
    if (entries.length < maxEntries) {
      entries.push({ path: item.path, type, size: type === 'file' && Number.isFinite(item.size) ? item.size : null });
    }
  }

  return {
    entries,
    totalEntries: raw.tree.length,
    fileCount: files,
    dirCount: dirs,
    // GitHub truncates very large trees; we also cap what we store/return.
    truncatedByGithub: Boolean(raw.truncated),
    truncatedByRepoLens: raw.tree.length > maxEntries,
    topExtensions: [...extensions.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([ext, count]) => ({ ext, count })),
  };
}

function decodeReadme(raw, maxBytes) {
  if (!raw || typeof raw.content !== 'string' || raw.encoding !== 'base64') return null;
  let buffer = Buffer.from(raw.content, 'base64');
  const truncated = buffer.length > maxBytes;
  if (truncated) buffer = buffer.subarray(0, maxBytes);
  // Cutting at a byte limit can split a multi-byte character; drop the broken tail.
  let content = buffer.toString('utf8');
  if (truncated) content = content.replace(/\uFFFD+$/, '');
  return {
    path: str(raw.path, 300),
    content,
    size: num(raw.size),
    truncated,
  };
}

/**
 * High-level repository fetcher. Returns normalised data only; raw GitHub
 * responses never leave this module.
 */
function createGithubService({ client, config }) {
  async function getRepository(owner, repo) {
    const { data } = await client.get(repoPath(owner, repo));
    const normalized = normalizeRepo(data);
    if (normalized.private) {
      throw new AppError(403, 'PRIVATE_REPO_UNSUPPORTED', 'Private repositories are not supported.');
    }
    return normalized;
  }

  async function getLanguages(owner, repo) {
    const { data } = await client.get(`${repoPath(owner, repo)}/languages`);
    return normalizeLanguages(data);
  }

  async function getContributors(owner, repo) {
    // 204 = empty repository; 403 here means "history too large to list".
    const res = await client.get(`${repoPath(owner, repo)}/contributors`, {
      query: { per_page: CONTRIBUTORS_LIMIT },
      allowStatuses: [403],
    });
    if (res.status === 403) {
      return { items: [], unavailableReason: 'GitHub does not list contributors for repositories with very large histories.' };
    }
    return { items: normalizeContributors(res.data), unavailableReason: null };
  }

  async function getCommits(owner, repo, branch) {
    const query = { per_page: COMMITS_SAMPLE };
    if (branch) query.sha = branch;
    const res = await client.get(`${repoPath(owner, repo)}/commits`, { query, allowStatuses: [409] });
    if (res.status === 409 || !Array.isArray(res.data)) return []; // 409 = empty repository
    return res.data.map((c) => normalizeCommit(c, owner, repo));
  }

  /**
   * `ref` is preferably a commit SHA (from the commits call): it avoids any
   * ambiguity with branch names containing slashes.
   */
  async function getTree(owner, repo, ref) {
    if (!ref) return null;
    const res = await client.get(`${repoPath(owner, repo)}/git/trees/${enc(ref)}`, {
      query: { recursive: 1 },
      allowStatuses: [404, 409],
    });
    if (res.status !== 200) return null;
    return normalizeTree(res.data, config.github.maxTreeEntries);
  }

  async function getReadme(owner, repo) {
    const res = await client.get(`${repoPath(owner, repo)}/readme`, { allowStatuses: [404] });
    if (res.status === 404) return null;
    return decodeReadme(res.data, config.github.maxReadmeBytes);
  }

  /**
   * Fetch everything needed for an analysis. Repository metadata is required;
   * other sections degrade independently and are reported in `warnings`.
   */
  async function fetchFullAnalysis(owner, repo) {
    const repository = await getRepository(owner, repo);
    // Use GitHub's canonical casing for subsequent calls.
    const o = repository.owner;
    const r = repository.name;
    const warnings = [];

    const section = async (name, fn) => {
      try {
        return await fn();
      } catch (err) {
        if (err.code === 'GITHUB_RATE_LIMITED') throw err;
        warnings.push({ section: name, code: err.code || 'UNKNOWN', message: err.expose ? err.message : 'Unavailable' });
        return null;
      }
    };

    const commitsPromise = section('commits', () => getCommits(o, r, repository.defaultBranch));
    // The tree is fetched by the head commit SHA when known (works for any branch name).
    const treePromise = commitsPromise.then((list) =>
      section('tree', () => getTree(o, r, (list && list[0] && list[0].sha) || repository.defaultBranch)),
    );
    const [languages, contributors, commits, tree, readme] = await Promise.all([
      section('languages', () => getLanguages(o, r)),
      section('contributors', () => getContributors(o, r)),
      commitsPromise,
      treePromise,
      section('readme', () => getReadme(o, r)),
    ]);

    return {
      repository,
      languages,
      contributors: contributors ? contributors.items : null,
      contributorsNote: contributors ? contributors.unavailableReason : null,
      commits: commits ? commits.slice(0, COMMITS_DISPLAYED) : null,
      activity: commits ? buildActivity(commits) : null,
      tree,
      readme,
      warnings,
    };
  }

  return { fetchFullAnalysis, getRepository };
}

module.exports = {
  createGithubService,
  normalizeRepo,
  normalizeLanguages,
  normalizeContributors,
  normalizeTree,
  buildActivity,
  decodeReadme,
  safeAvatar,
};
