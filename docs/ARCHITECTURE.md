# RepoLens — Architecture

## 1. Overview

```
                    Browser (React SPA)
                           │  same-origin /api requests, httpOnly cookie
                           ▼
          ┌───────────────────────────────────┐
          │ NGINX gateway (deploy/nginx)       │  serves built SPA, least_conn LB,
          │                                   │  passive failover, timeouts
          └──────────────┬────────────────────┘
                 ┌───────┴────────┐
                 ▼                ▼
        ┌──────────────┐  ┌──────────────┐
        │ api1 Express │  │ api2 Express │   stateless, identical config
        └──────┬───────┘  └──────┬───────┘
               └────────┬────────┘
                        ▼
                 ┌────────────┐
                 │  MongoDB   │  users, saved repos, history, analysis cache,
                 └────────────┘  AI cache, rate-limit counters
                        ▲
     GitHub REST API ◄──┘ (fixed origin; only owner/repo come from users)
     Gemini API (optional, server-side only)
```

Local development uses the same code without Docker: Vite dev server (port 5173) proxies `/api` to one Express instance (port 5000) and a local MongoDB.

## 2. Repository layout

```
repolens/
├─ server/                 Express API (CommonJS)
│  ├─ src/
│  │  ├─ config/           env parsing + validation (single source of config)
│  │  ├─ controllers/      HTTP handlers (thin)
│  │  ├─ middleware/       request context/logging, auth, rate limit, CSRF guard, errors
│  │  ├─ models/           Mongoose models
│  │  ├─ routes/           route table
│  │  ├─ services/         GitHub client/service, cache, analysis, Gemini, AI, auth, limiters
│  │  ├─ utils/            logger, errors, pagination, semaphore
│  │  ├─ validators/       URL / owner / repo / auth validation
│  │  ├─ app.js            app factory (dependency injection for tests)
│  │  ├─ db.js             Mongo connection + global query sanitisation
│  │  └─ server.js         process entry: connect, listen, graceful shutdown
│  ├─ tests/               Jest + Supertest (unit + integration)
│  └─ Dockerfile
├─ client/                 React 19 + Vite SPA (plain CSS)
│  └─ src/{pages,components,api,context,hooks,utils,styles,test}
├─ deploy/                 nginx.conf, gateway Dockerfile (SPA build + NGINX)
├─ e2e/                    Playwright tests (mock upstream)
├─ load-tests/             autocannon script + results
├─ scripts/lb-test.js      load-balancer verification
├─ tools/mock-upstream/    mock GitHub + Gemini (tests only)
├─ docker-compose.yml      mongo + api1 + api2 + gateway
├─ docker-compose.test.yml overlay: mock upstream, instance ids exposed
└─ docs/
```

## 3. Data model (MongoDB)

| Collection | Purpose | Key indexes |
|---|---|---|
| `users` | email (unique, lower-case), username, bcrypt hash (`select:false`), `tokenVersion` | `email` unique |
| `savedrepos` | user → repository bookmarks with a snapshot (stars, language, description) | `{user, fullNameKey}` unique, `{user, createdAt}` |
| `analysishistories` | one row per (user, repo): `count`, `lastAnalyzedAt` | `{user, fullNameKey}` unique, `{user, lastAnalyzedAt}` |
| `cacheentries` | shared cache: `repo:<owner>/<repo>` analyses, `ai:<model>:<repo>:<action>` insights | `key` unique, TTL on `purgeAt` |
| `rate_limits` | rate-limiter-flexible counters for all limiters/instances | `key` unique, TTL on `expire` (created by the library) |

`fullNameKey` is the lower-cased `owner/repo` so GitHub's case-insensitive names never produce duplicates.

### MongoDB deployment options

* `npm run dev`: whatever `MONGO_URI` in `server/.env` points to (local MongoDB or Atlas `mongodb+srv://`).
* Docker Compose: `MONGO_URI` from the root `.env`. The bundled `mongo` service has the profile `local-db` and starts only when that profile is active (`COMPOSE_PROFILES=local-db`); the APIs depend on it with `required: false`, so with an external database (Atlas) nothing waits for it. The test overlay always uses the bundled MongoDB.

## 4. REST API

All responses: `{ success: true, data, message }` or `{ success: false, message, code, requestId, [details], [retryAfterSec] }`.

| Method & path | Auth | Limiters | Description |
|---|---|---|---|
| GET `/api/health` | – | none | Liveness |
| GET `/api/ready` | – | none | Mongo ping + not draining (503 otherwise) |
| POST `/api/repos/parse` | – | general | Validate a URL → `{owner, repo}` (no GitHub call) |
| POST `/api/repos/analyze` `{url}` | optional | general + analysis | Full analysis by URL |
| GET `/api/repos/:owner/:repo[?refresh=true]` | optional | general + analysis | Full analysis by name |
| GET `/api/ai/status` | – | general | `{configured, model, actions}` |
| POST `/api/ai/:owner/:repo` `{action}` | optional | general + ai | AI insight (`explain`, `structure`, `stack`, `improvements`, `readme`) |
| POST `/api/auth/register` | – | general + auth | Create account, sets cookie |
| POST `/api/auth/login` | – | general + auth | Sets cookie |
| POST `/api/auth/logout` | optional | general | Revokes all tokens (`tokenVersion++`), clears cookie |
| GET `/api/auth/me` | required | general | Profile + counts |
| GET `/api/saved?page&limit` | required | general | Paginated (max 50) |
| GET `/api/saved/check/:owner/:repo` | required | general | Is it saved? |
| POST `/api/saved` `{owner, repo, note?}` | required | general + mutation | Verifies the repo exists on GitHub first |
| DELETE `/api/saved/:id` | required | general + mutation | Owner-scoped delete |
| GET `/api/history?page&limit` | required | general | Paginated |
| DELETE `/api/history/:id`, DELETE `/api/history` | required | general + mutation | Owner-scoped |

## 5. GitHub integration

* `githubClient.js` — low-level: fixed origin from `GITHUB_API_BASE_URL` (default `https://api.github.com`), path-only calls, origin re-checked per request, redirects followed manually only when they stay on the same origin (max 2 — GitHub answers renamed/transferred repositories with 301), an overall retry deadline, `AbortSignal.timeout`, bounded retries with exponential backoff + jitter **only** for network errors, timeouts and 5xx; 401/403/404/409/422/429 are never retried. A semaphore caps concurrent upstream calls per process. Rate-limit headers are parsed; when the core quota is known to be exhausted, further calls short-circuit until the reset time. 403/429 rate limits map to `GITHUB_RATE_LIMITED` (503 + `Retry-After`) even on endpoints where a plain 403 is an expected answer (e.g. contributors of very large repositories).
* `githubService.js` — fetches repository metadata (required) then languages, contributors, 100 recent commits, recursive tree (by the head commit SHA from the commits call, so branch names with slashes are unambiguous) and README in parallel. Each optional section degrades independently and is reported in `warnings`. All upstream data is normalised: avatar URLs restricted to `avatars.githubusercontent.com`, GitHub links rebuilt from validated names, `homepage` restricted to http(s), sizes capped (tree entries, README bytes, strings).
* Activity is computed from the sampled commits (weekly for 12 weeks, monthly for 12 months) and labelled as a sample — nothing is invented.

## 6. Caching

* `repo:<owner>/<repo>` documents hold the full normalised analysis. Fresh for `CACHE_TTL_SEC` (default 30 min); partial analyses (some sections failed) only for 2 minutes.
* Expired → refresh. Refresh fails with an upstream error (`GITHUB_*`) and an old entry exists → the stale entry is returned with `meta.stale = true` and a message; the UI shows a warning banner.
* Entries are physically deleted by a TTL index `CACHE_STALE_RETENTION_SEC` (default 7 days) after expiry.
* Partial refresh: if a refresh fails for some sections and the previous entry had them, the previous data is kept for those sections (warning marked `servedFromCache`), instead of overwriting good data with empty sections. The UI distinguishes "could not be loaded" from "previous snapshot".
* Forced refresh (`?refresh=true`) is honoured only for signed-in users and at most once per 60 s per repository; anonymous requests always use the cache.
* Identical concurrent refreshes in one process share a single upstream fetch (`inFlight` map). Across instances, duplicate work is possible during a cold-cache race; this is accepted (it's bounded by the semaphore and only affects the first request) rather than adding a distributed lock.
* AI insights are cached per model/repo/action for `AI_CACHE_TTL_SEC` (default 24 h) to save Gemini quota.

## 7. Authentication

* bcrypt (cost 12; 4 in tests) with password length 8–72 (bcrypt's byte limit is enforced, not silently truncated).
* JWT HS256 (`sub`, `ver`) with algorithm pinned on verify, in an `httpOnly`, `SameSite=Strict`, `path=/api` cookie; `Secure` in production. Each request reloads the user and compares `ver` with `tokenVersion`, so logout revokes every outstanding token and deleted users are rejected. No session state lives in process memory.
* CSRF: `SameSite=Strict` plus a server rule that every POST/PUT/PATCH/DELETE with a body must be `application/json` (impossible cross-site without a CORS preflight, which is refused for unknown origins).
* Login uses a dummy hash comparison for unknown emails to equalise timing and returns the same error for unknown email / wrong password. (Registration does reveal whether an email is taken — accepted trade-off, see SECURITY_REVIEW.)
* If the database fails while a session is checked, the request fails with 503 `DATABASE_UNAVAILABLE` and the cookie is **kept**; the cookie is only cleared for invalid/expired/revoked tokens.
* Logout increments `tokenVersion`, so it signs the user out on **all** devices.

## 8. Rate limiting

| Limiter | Default | Key | Applies to |
|---|---|---|---|
| general | 100 / 15 min | client IP | every `/api` route except health/ready |
| analysis | 20 / 15 min | user id, else IP | analysis routes |
| ai | 5 / 60 s | user id, else IP | AI insight route (which also consumes the **analysis** limiter, since it may trigger an analysis) |
| auth | 5 / 15 min | client IP | login + register |
| loginAccount | 10 / 15 min | email | **failed** logins per account (spread-out credential stuffing); reset on success; checked before the password |
| mutation | 60 / 15 min | user id | save/delete routes |

* Storage: `RateLimiterMongo` with the native client of the shared Mongoose connection, one `rate_limits` collection, distinct `keyPrefix` per limiter → **all instances share counters**.
* Responses: 429 with `Retry-After`, `RateLimit-Limit/Remaining/Reset`, body `{success:false, code:'RATE_LIMITED', details:{limiter}}` — no internal counters are exposed.
* Client IP: `trust proxy` is `false` by default (X-Forwarded-For ignored). In Docker it is `1`: exactly one trusted hop, and NGINX **overwrites** `X-Forwarded-For` with `$remote_addr`, so clients cannot spoof it. `TRUST_PROXY=true` is rejected at startup.
* Failure policy: if MongoDB is unreachable the library falls back to an in-memory `insuranceLimiter` with the same limits (limits stay enforced, per instance — worst case N× the limit across N instances during the outage). If even that errors, the middleware fails **closed** with 503 `RATE_LIMITER_UNAVAILABLE`.

## 9. Load balancing

* NGINX `upstream` with `least_conn`, `zone`, and `resolve` (runtime DNS re-resolution of the Compose service names, open-source NGINX ≥ 1.27.3) and keep-alive connections.
* **Passive** health handling only (open-source NGINX has no active health checks): `max_fails=1 fail_timeout=30s` and `proxy_next_upstream error timeout` with `proxy_next_upstream_tries 2`, `proxy_connect_timeout 1s`, resolver `valid=5s`. Application-level 502/503/504 are **not** retried (they mean "GitHub/DB unavailable", not "instance dead"; retrying would double upstream calls and mark healthy instances as failed). Non-idempotent requests (POST/DELETE) are not retried on another instance, avoiding duplicate writes.
* Why these values: a stopped container's IP does not refuse connections, it just stops answering, and NGINX keeps the stale IP until it re-resolves DNS. Measured with the old settings (3 fails/10 s, 3 s connect timeout, no drain), 0.06–0.16 % of requests during a stop got 504. The API now drains: on SIGTERM it closes its listener immediately (fast "connection refused" → retry on the other instance, instance marked down for 30 s) and stays up `SHUTDOWN_DRAIN_MS` = 7 s, longer than the 5 s DNS validity, so NGINX drops it before the IP vanishes. Result: 0 errors in 10/10 runs (TEST_REPORT §6).
* Docker health checks (`/api/health` for APIs, `mongosh ping` for Mongo, `/nginx-health` for the gateway) control start-up order and restart policy.
* Graceful shutdown: on SIGTERM the instance flips `/api/ready` to 503, stops accepting connections, waits `SHUTDOWN_DRAIN_MS`, finishes in-flight requests, closes Mongo, and exits (forced after `SHUTDOWN_TIMEOUT_MS` + drain). Containers run `node` directly so signals arrive. `/api/ready` is denied at the gateway (403) — it is for direct health checks only.
* Per-instance (not shared) state, by design: the in-flight de-duplication map (identical concurrent analyses in one process share one GitHub fetch; across instances the Mongo cache de-duplicates after the first write) and the last-seen GitHub rate-limit headers.
* `X-Instance-Id` / `instance` in health responses only when `EXPOSE_INSTANCE_ID=true` (test overlay), so production responses do not reveal topology.

## 10. AI (Gemini)

* Called only from the backend via REST with `x-goog-api-key` header (never in URLs, never sent to the browser).
* Input bounded by `GEMINI_MAX_INPUT_CHARS` (metadata, ≤3-level tree paths, 15 commit titles, README excerpt).
* Prompt-injection defence: a fixed system instruction declares repository content untrusted; repository data is wrapped between a **random per-request boundary** that repository content cannot predict or close; the task is restated after the data. Output is rendered as Markdown in a **restricted** mode: raw HTML disabled, images never loaded (shown as `[image: alt]`, so a manipulated answer cannot beacon to a third party), and only `https://github.com` links are clickable (other URLs are shown as plain text). It is labelled as AI-generated and unverified.
* AI answers computed from an analysis that had failed sections (warnings) or stale data are cached for at most 5 minutes instead of `AI_CACHE_TTL_SEC`.
* Errors: missing key → `AI_NOT_CONFIGURED` (UI shows a configuration state), 429 → `AI_QUOTA_EXCEEDED`, 400/401/403/404 → `AI_CONFIG_ERROR`, timeouts → `AI_TIMEOUT`, blocked → `AI_BLOCKED`, 500/503 → one retry, then `AI_UNAVAILABLE` (502, `Retry-After: 30`).
* Model and deadline: default `gemini-3.5-flash-lite`, overall deadline `GEMINI_TIMEOUT_MS` = 75 s shared by both attempts. Chosen by measurement (TEST_REPORT §7a): `gemini-3.5-flash` took 22–88 s under load, flash-lite ~3 s.

## 11. Frontend

* React Router routes: `/`, `/repo/:owner/:repo` (tabs via `?tab=`), `/login`, `/register`, `/dashboard`, `/saved`, `/history`, `*`.
* Heavy pages are code-split (`React.lazy`); the Markdown stack loads only with the analysis page.
* README rendering: `react-markdown` + `remark-gfm` + `rehype-raw` + `rehype-sanitize` (GitHub-like allowlist), custom `urlTransform` that allows only http(s)/mailto/anchors and resolves relative links/images against the repository's default branch.
* All data shown comes from the API; there are no fake timers or placeholder data. Loading skeletons appear only while a request is pending.
