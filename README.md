# RepoLens — GitHub Repository Analyzer

RepoLens turns a public GitHub repository URL into a readable engineering report: metadata and stats, language breakdown, file structure explorer, contributors, recent commits and activity, a safely rendered README, and optional Gemini-powered explanations. Accounts are optional; signed-in users can save repositories and keep an analysis history.

It is built as a production-minded MERN application: a React SPA, a stateless Express API, MongoDB for users, cache and shared rate-limit counters, and an NGINX gateway that load-balances two API instances.

> Test results, load-test numbers and what was/wasn't verified: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md). Security review: [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md). Design details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 1. Features

- **Analyze any public repo** by URL (`https://github.com/owner/repo`, `github.com/owner/repo`, `.git` and `/tree/...` URLs accepted). No account needed.
- **Overview**: name, owner + avatar, description, topics, stars, forks, watchers, open issues/PRs, main language, default branch, license, created / last push dates, link to GitHub.
- **Languages**: GitHub's byte counts as a proportional bar + table, with a note that bytes ≠ effort.
- **Structure explorer**: recursive tree with expand/collapse, path filter, file sizes and extensions, most common file types, handling of truncated trees. No code is downloaded or executed.
- **Contributors** and **recent commits** (message, author, avatar, date, short SHA, link).
- **Activity**: commits per week (12 weeks) / per month (12 months) from the 100 most recent commits, clearly labelled as a sample.
- **README viewer**: GitHub-flavoured Markdown with sanitised HTML, safe links and resolved relative images.
- **AI assistant (optional, Gemini)**: explain the repository, folder structure, tech stack, improvement suggestions, README summary. Clearly marked as AI-generated.
- **Accounts**: register, log in/out, dashboard, saved repositories, analysis history (paginated, owner-only).
- **Resilience**: MongoDB cache with TTL, stale-while-error fallback, GitHub quota awareness, timeouts, bounded retries.
- **Abuse protection**: MongoDB-backed rate limiting shared by all instances (general, analysis, AI, auth, mutation limiters).
- **Load balancing**: NGINX `least_conn` across two API containers with passive failover.

## 2. Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, plain CSS, react-markdown + remark-gfm + rehype-raw + rehype-sanitize |
| Backend | Node.js ≥ 20 (tested on 22), Express 5, Mongoose 9, helmet, cors, cookie-parser, bcryptjs, jsonwebtoken, rate-limiter-flexible (MongoDB store) |
| Data | MongoDB (tested with 8.x) |
| Integrations | GitHub REST API (optional token), Gemini REST API (optional key) |
| Infrastructure | Docker, Docker Compose, NGINX 1.27 |
| Testing | Jest + Supertest (API), Vitest + React Testing Library (UI), Playwright (E2E), autocannon (load), ESLint 10 |

No TypeScript, Tailwind, Redis, Python, LangChain or Kafka.

## 3. Architecture

```
Browser ──► NGINX gateway (SPA + /api load balancer, least_conn, passive failover)
                 ├──► api1 (Express) ─┐
                 └──► api2 (Express) ─┴──► MongoDB (users, saved, history, cache, rate limits)
                                       └──► GitHub REST API / Gemini API (fixed origins)
```

API instances keep no important state in memory: sessions are signed JWT cookies validated against MongoDB (`tokenVersion` for revocation), and rate-limit counters, cache and user data live in MongoDB. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 4. Folder structure

```
repolens/
├─ server/            Express API: src/{config,controllers,middleware,models,routes,services,utils,validators}, tests/, Dockerfile
├─ client/            React SPA: src/{pages,components,api,context,hooks,utils,styles,test}
├─ deploy/            nginx/nginx.conf, gateway/Dockerfile (builds SPA, serves via NGINX)
├─ e2e/               Playwright config + specs
├─ load-tests/        autocannon runner + results/
├─ scripts/           lb-test.js (load-balancer verification)
├─ tools/             mock-upstream (fake GitHub + Gemini, tests only)
├─ docs/              ARCHITECTURE, IMPLEMENTATION_PLAN, TEST_REPORT, SECURITY_REVIEW
├─ docker-compose.yml, docker-compose.test.yml
└─ .env.example, server/.env.example, client/.env.example
```

## 5. Prerequisites

- Node.js 20+ and npm 10+ (developed with Node 22.15 / npm 11.5)
- MongoDB 6+ reachable from the API (local install, Docker, or Atlas)
- For the Docker setup: Docker Engine with Compose v2
- Optional: a GitHub token, a Gemini API key

## 6. Installation

```bash
git clone <your fork> repolens && cd repolens
npm install                      # installs root tools + server + client workspaces
cp server/.env.example server/.env
cp client/.env.example client/.env   # optional
```

Set `JWT_SECRET` in `server/.env` (any value ≥ 32 characters; required in production):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## 7. Environment configuration

### Backend (`server/.env`)

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enforces `JWT_SECRET`, secure cookies and HTTPS upstreams |
| `PORT` | `5000` | |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/repolens` | Shared by all instances |
| `JWT_SECRET` | – | ≥ 32 chars, same value on every instance. Required unless `NODE_ENV` is `development`/`test`; there a random per-process secret is used (sessions reset on restart) |
| `JWT_EXPIRES_IN_SEC` | `604800` | 7 days |
| `COOKIE_SECURE` | `true` in production | Set `false` only for plain-HTTP local setups |
| `CORS_ORIGINS` | `http://localhost:5173` | Extra allowed cross-origin browser origins. Same-origin requests are always allowed |
| `TRUST_PROXY` | (none) | Number of trusted proxy hops (`1` behind NGINX) or proxy IP list. `true` is rejected |
| `GITHUB_TOKEN` | – | Optional; 60 → 5,000 GitHub requests/hour |
| `GITHUB_TIMEOUT_MS` / `GITHUB_MAX_RETRIES` / `GITHUB_MAX_CONCURRENCY` | `10000` / `2` / `8` | |
| `GEMINI_API_KEY` | – | Optional; enables the AI assistant |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any `generateContent` model id |
| `GEMINI_TIMEOUT_MS` / `GEMINI_MAX_INPUT_CHARS` | `75000` / `24000` | Overall deadline incl. one retry on Gemini 500/503 overload. Keep below the frontend (90 s) and NGINX (95 s) timeouts |
| `CACHE_TTL_SEC` / `CACHE_STALE_RETENTION_SEC` / `AI_CACHE_TTL_SEC` | `1800` / `604800` / `86400` | |
| `RATE_LIMIT_<NAME>_POINTS` / `_DURATION_SEC` | see below | `GENERAL` 100/900, `ANALYSIS` 20/900, `AI` 5/60, `AUTH` 5/900, `LOGIN_ACCOUNT` 10/900 (failed logins per email), `MUTATION` 60/900 |
| `SHUTDOWN_TIMEOUT_MS` / `SHUTDOWN_DRAIN_MS` | `10000` / `0` | Drain delay after closing the listener on SIGTERM; Compose sets 7000 (see §15) |
| `INSTANCE_ID` / `EXPOSE_INSTANCE_ID` | `api-<pid>` / `false` | Expose `X-Instance-Id` only for LB testing |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent` |

`GITHUB_API_BASE_URL` and `GEMINI_API_BASE_URL` exist only so tests can point the server at the mock upstream. Leave them unset in real deployments. In production they must be `https://` unless `ALLOW_INSECURE_UPSTREAM=true` (set only by the Docker test overlay).

### Frontend (`client/.env`)

| Variable | Default | Notes |
|---|---|---|
| `VITE_API_PROXY_TARGET` | `http://localhost:5000` | Where the dev server proxies `/api` |

The frontend never holds secrets; all API keys stay on the server.

### Docker (`.env` in the repository root)

See [`.env.example`](.env.example): `JWT_SECRET` (required), `GITHUB_TOKEN`, `GEMINI_API_KEY`, `GATEWAY_PORT` (default 8080), `CORS_ORIGINS`, `COOKIE_SECURE`, rate limits.

## 8. Local development (no Docker)

1. Start MongoDB (e.g. the Windows/macOS service, or `docker run -d -p 27017:27017 mongo:8.0`).
2. Run both dev servers:

```bash
npm run dev
```

- UI: http://localhost:5173 (Vite, hot reload; `/api` is proxied to the API)
- API: http://localhost:5000 (`node --watch`)

Or individually: `npm run dev -w server`, `npm run dev -w client`.

## 9. MongoDB setup

Any MongoDB 6+ works. RepoLens creates its collections and indexes automatically on start-up (unique email, per-user uniqueness of saved/history items, TTL indexes for cache and rate-limit documents). For Atlas, put the SRV connection string in `MONGO_URI`.

## 10. GitHub token (optional)

Without a token, GitHub allows 60 requests/hour per server IP; one uncached analysis uses about 6 requests. To raise the limit to 5,000/hour, create a **fine-grained personal access token** at GitHub → Settings → Developer settings → Personal access tokens, with **Public repositories (read-only)** access and no extra permissions, and set `GITHUB_TOKEN`. The token is only used server-side and never logged or sent to the browser.

## 11. Gemini API (optional)

Create a key in Google AI Studio and set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`). Without it, the AI tab shows a "not configured" state and everything else works.

## 12. Running tests

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | server + client suites | MongoDB at `mongodb://127.0.0.1:27017` (override with `TEST_MONGO_URI`) |
| `npm run test:server` | Jest + Supertest unit/integration (GitHub & Gemini mocked) | MongoDB |
| `npm run test:client` | Vitest + React Testing Library | – |
| `npm run test:e2e` | Playwright: starts mock upstream, API (:5055) and Vite (:5174) | MongoDB, a browser: `npx playwright install chromium` **or** `PW_CHANNEL=msedge` / `chrome` |
| `npm run lint` | ESLint over the whole repo | – |
| `npm run build` | Production build of the SPA (`client/dist`) | – |

Server tests use a separate database per test file and drop it afterwards. E2E uses `repolens_e2e` (`E2E_MONGO_URI`) and resets it at the start.

## 13. Load tests

Load tests never call real GitHub/Gemini. Start the API against the mock upstream (the Docker test overlay does this for you), then:

```bash
LOAD_BASE_URL=http://localhost:8080 npm run test:load
```

Options: `LOAD_DURATION_SEC` (default 10), `LOAD_CONNECTIONS` (default `10,25,50`), `LOAD_SCENARIOS` (`health,analysis-cached,ai-status`), `LOAD_LABEL`. Results go to `load-tests/results/load-<label>.json`. Raise the rate limits for throughput runs, otherwise you are (correctly) measuring 429s. Measured results are in [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

## 14. Docker Compose

```bash
cp .env.example .env          # set JWT_SECRET (and optional keys)
docker compose up -d --build  # mongo + api1 + api2 + gateway
open http://localhost:8080
docker compose logs -f api1 api2 gateway
docker compose down           # add -v to delete the MongoDB volume
```

Load-balancer test stack (mock GitHub/Gemini, instance ids exposed):

```bash
docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
npm run test:lb               # LB_BASE_URL defaults to http://localhost:8080
LOAD_BASE_URL=http://localhost:8080 npm run test:load
```

## 15. NGINX load balancing

`deploy/nginx/nginx.conf` defines an upstream with `least_conn` over `api1:5000` and `api2:5000` (re-resolved at runtime via Docker DNS). NGINX serves the built SPA and proxies `/api/`:

- **Passive failure handling** (open-source NGINX has no active health checks): one connection error/timeout takes an instance out for 30 s (`max_fails=1 fail_timeout=30s`); the request is retried once on the other instance (`proxy_next_upstream error timeout`), except for non-idempotent methods. Application 502/503/504 responses (e.g. "GitHub unavailable") are passed through, not retried.
- **Timeouts**: connect 1 s (same Docker network), read 95 s (AI), next-upstream window 10 s. DNS re-resolved every 5 s.
- **Drain on stop**: on SIGTERM the API closes its listener at once (new connections are refused instantly, so NGINX fails over without waiting) and stays alive `SHUTDOWN_DRAIN_MS` (7 s) so NGINX drops it before its IP disappears. These values were tuned by measurement; see [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) §6.
- **`/api/ready`** is not reachable through the gateway (403); it is for health checks that talk to instances directly.
- **Headers**: `X-Forwarded-For` is *overwritten* with the client address, `X-Real-IP`, `X-Forwarded-Proto`, `X-Request-Id`; the API trusts exactly one hop (`TRUST_PROXY=1`).
- **Container health checks** gate start-up; the API drains on SIGTERM (readiness → 503, in-flight requests finish).
- **Container hardening**: API containers run with a read-only root filesystem, all Linux capabilities dropped and `no-new-privileges`; MongoDB is only on an internal network (`data`) with no route out and no published port.

`npm run test:lb` verifies: both instances receive traffic, a session created on one works on the other, the rate limit is shared, and traffic fails over when `api1` is stopped and returns when it restarts.

## 16. API reference

Success: `{ "success": true, "data": {}, "message": "..." }` — Failure: `{ "success": false, "message": "...", "code": "GITHUB_RATE_LIMITED", "requestId": "..." }`.

| Method | Path | Body / query | Auth |
|---|---|---|---|
| GET | `/api/health` | – | – |
| GET | `/api/ready` | – | – |
| POST | `/api/repos/analyze` | `{ "url": "https://github.com/owner/repo" }` | optional |
| GET | `/api/repos/:owner/:repo` | `?refresh=true` to bypass cache | optional |
| POST | `/api/repos/parse` | `{ "url" }` → `{ owner, repo }` | – |
| GET | `/api/ai/status` | – | – |
| POST | `/api/ai/:owner/:repo` | `{ "action": "explain" \| "structure" \| "stack" \| "improvements" \| "readme" }` | optional |
| POST | `/api/auth/register` | `{ email, username, password }` | – |
| POST | `/api/auth/login` | `{ email, password }` | – |
| POST | `/api/auth/logout` | `{}` | cookie |
| GET | `/api/auth/me` | – | required |
| GET | `/api/saved` | `?page=1&limit=10` (max 50) | required |
| GET | `/api/saved/check/:owner/:repo` | – | required |
| POST | `/api/saved` | `{ owner, repo, note? }` | required |
| DELETE | `/api/saved/:id` | – | required |
| GET | `/api/history` | `?page&limit` | required |
| DELETE | `/api/history/:id` / `/api/history` | – | required |

Mutating requests must use `Content-Type: application/json`. Rate-limited responses are `429` with `Retry-After` and `RateLimit-*` headers.

Example:

```bash
curl -s -X POST http://localhost:5000/api/repos/analyze \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://github.com/expressjs/express"}'
```

## 17. Common errors

| Symptom / code | Cause | Fix |
|---|---|---|
| `GITHUB_RATE_LIMITED` (503) | GitHub quota exhausted (60/h without token) | Set `GITHUB_TOKEN`; cached repos still load |
| `REPO_NOT_FOUND` (404) | Private, renamed, deleted or mistyped repo | Check the URL; private repos are not supported |
| `RATE_LIMITED` (429) | RepoLens per-client limit | Wait for `Retry-After`, or raise `RATE_LIMIT_*` |
| `AI_NOT_CONFIGURED` (503) | No `GEMINI_API_KEY` | Add the key, restart the API |
| `AI_CONFIG_ERROR` / `AI_QUOTA_EXCEEDED` | Invalid key/model, or quota used up | Check key and `GEMINI_MODEL`; wait |
| `CORS_NOT_ALLOWED` (403) | Browser origin differs from the API host and isn't allowlisted | Add it to `CORS_ORIGINS` |
| `DATABASE_UNAVAILABLE` / `/api/ready` 503 | MongoDB unreachable | Check `MONGO_URI` / that MongoDB is running |
| API exits with `JWT_SECRET must be set` | Production without a strong secret | Set a ≥ 32-char `JWT_SECRET` |
| Logged in but every request is 401 after deploy | Instances have different `JWT_SECRET` | Use the same secret everywhere |
| `Missing required sub-document 'driver'` in Jest | MongoDB driver 7 + Jest sandbox | Already handled in `server/tests/helpers/setup.js` (`runtimeAdapters`) |
| Vite: "Found another Vite dev process" | Another dev server for this project is running | Stop it (Vite 8 lock) |

## 18. Deployment notes

- Put the gateway behind TLS (a load balancer or NGINX with certificates). Compose already defaults to `COOKIE_SECURE=true` (browsers accept Secure cookies on `http://localhost`; set `false` only for plain HTTP on another host name).
- Use a managed or replica-set MongoDB with authentication; never expose it publicly. The bundled Compose MongoDB has **no authentication** — it relies on network isolation (internal network, no published port).
- Set a strong, shared `JWT_SECRET`; rotate by deploying a new secret (all users are logged out).
- If another proxy sits in front of NGINX, adjust `TRUST_PROXY` to the real hop count and make the outermost proxy overwrite `X-Forwarded-For`.
- Scale API instances by adding `server apiN:5000 ...` lines to the upstream and services to Compose; no other state needs to move.
- Keep `EXPOSE_INSTANCE_ID=false` in production.
- Run `npm audit --omit=dev` regularly; see the security review for current status.
