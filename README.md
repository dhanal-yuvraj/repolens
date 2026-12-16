<div align="center">

# 🔍 RepoLens

**Understand any public GitHub repository before you clone it.**

Paste a repository URL and get a readable engineering report: stats, languages, file structure, contributors, commit activity, a safely rendered README and optional AI explanations.

![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas%20%7C%208.x-47A248?logo=mongodb&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![NGINX](https://img.shields.io/badge/NGINX-load%20balancer-009639?logo=nginx&logoColor=white)
![Tests](https://img.shields.io/badge/tests-223%20passing-brightgreen)

### 🌐 Live demo

**[➡️ repolens-gules-two.vercel.app](https://repolens-gules-two.vercel.app)**

<sub>Frontend on Vercel · API on Render (free tier: the first request after ~15 min idle can take 30–60 s while the server wakes up)</sub>

</div>

---

## 📸 Screenshots

**Landing page** — paste any public GitHub URL

![RepoLens landing page](docs/screenshots/landing.png)

**Analysis overview** — stats, language breakdown and commit activity

![RepoLens analysis overview for facebook/react](docs/screenshots/analysis-overview.png)

<table>
  <tr>
    <td width="50%"><b>File explorer</b><br/><img src="docs/screenshots/analysis-files.png" alt="RepoLens file explorer"/></td>
    <td width="50%"><b>README viewer</b><br/><img src="docs/screenshots/analysis-readme.png" alt="RepoLens README viewer"/></td>
  </tr>
</table>

---

## ✨ Features

| | |
|---|---|
| 🔗 **Analyze by URL** | `https://github.com/owner/repo`, `github.com/owner/repo`, `.git` and `/tree/...` URLs. No account needed. |
| 📊 **Overview** | Owner, description, topics, stars, forks, watchers, open issues/PRs, main language, default branch, license, dates. |
| 🧬 **Languages** | GitHub's byte counts as a proportional bar and table (with a note that bytes ≠ effort). |
| 🗂️ **File explorer** | Recursive tree with expand/collapse, path filter, sizes, most common file types. No code is downloaded or run. |
| 👥 **Contributors & commits** | Top contributors and recent commits with author, date, short SHA and links. |
| 📈 **Activity** | Commits per week (12 weeks) / per month (12 months) from the 100 most recent commits, labelled as a sample. |
| 📖 **README viewer** | GitHub-flavoured Markdown with sanitised HTML, safe links and resolved relative images. |
| 🤖 **AI assistant** *(optional)* | Gemini explains the repo, its structure, tech stack, improvement ideas or README — clearly marked as AI-generated. |
| 👤 **Accounts** *(optional)* | Register / log in, dashboard, saved repositories, analysis history. |
| 🛡️ **Built for production** | MongoDB cache with stale fallback, shared rate limiting, NGINX load balancing across two API instances, hardened security. |

---

## 🧱 Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, plain CSS, react-markdown + rehype-sanitize |
| Backend | Node.js 22, Express 5, Mongoose 9, helmet, bcryptjs, jsonwebtoken, rate-limiter-flexible |
| Database | MongoDB — **MongoDB Atlas** or a local / bundled MongoDB 8 |
| Integrations | GitHub REST API (optional token), Google Gemini API (optional key) |
| Infrastructure | Docker Compose, NGINX 1.27 (gateway + load balancer) |
| Testing | Jest + Supertest, Vitest + React Testing Library, Playwright, autocannon, ESLint |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    B[Browser] --> G[NGINX gateway<br/>SPA + /api load balancer]
    G --> A1[API instance 1<br/>Express]
    G --> A2[API instance 2<br/>Express]
    A1 --> M[(MongoDB / Atlas<br/>users · saved · history<br/>cache · rate limits)]
    A2 --> M
    A1 --> GH[GitHub REST API]
    A2 --> GH
    A1 --> GM[Gemini API]
    A2 --> GM
```

The API instances are stateless: sessions are signed JWTs in httpOnly cookies checked against MongoDB, and the cache and rate-limit counters live in MongoDB, so any instance can serve any request. Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 🚀 Quick start

**Prerequisites:** Node.js 20+ (developed on 22), npm 10+, and a MongoDB — [MongoDB Atlas](https://www.mongodb.com/atlas) (free tier works) or a local install.

```bash
git clone https://github.com/dhanal-yuvraj/repolens.git
cd repolens
npm install
cp server/.env.example server/.env
```

Edit `server/.env`:

```ini
# MongoDB Atlas (or mongodb://127.0.0.1:27017/repolens for a local MongoDB)
MONGO_URI=mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/repolens?retryWrites=true&w=majority

# At least 32 random characters — generate one with:
#   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
JWT_SECRET=

# Optional
GITHUB_TOKEN=        # 60 -> 5,000 GitHub requests/hour
GEMINI_API_KEY=      # enables the AI assistant
```

Run it:

```bash
npm run dev
```

- App: **http://localhost:5173**
- API: http://localhost:5000

---

## 🍃 MongoDB Atlas setup

1. Create a free cluster at [cloud.mongodb.com](https://cloud.mongodb.com).
2. **Database Access** → add a database user with read/write access.
3. **Network Access** → add your IP address (and your server's IP when you deploy).
4. **Connect → Drivers** → copy the `mongodb+srv://...` string, add `/repolens` before the `?`, and put it in `MONGO_URI`.

RepoLens creates its collections and indexes automatically on start-up (unique emails, per-user uniqueness, TTL expiry for cache and rate-limit documents).

| Collection | Contents |
|---|---|
| `users` | Accounts — email, username, **bcrypt-hashed** password |
| `savedrepos` | Repositories saved by each user |
| `analysishistories` | Each user's analysis history |
| `cacheentries` | Cached GitHub analyses and AI answers (auto-expire) |
| `rate_limits` | Rate-limit counters shared by all API instances |

---

## 🔑 Optional API keys

**GitHub token** — without one, GitHub allows 60 requests/hour (one analysis uses ~6). Create a **fine-grained personal access token** (GitHub → Settings → Developer settings → Personal access tokens) with **Public repositories (read-only)** and set `GITHUB_TOKEN`.

**Gemini API key** — create one in [Google AI Studio](https://aistudio.google.com) and set `GEMINI_API_KEY`. Default model: `gemini-3.5-flash-lite` (answers in ~3–5 s). Without a key the AI tab shows a "not configured" message and everything else works.

Keys are used only on the server — never sent to the browser or logged.

---

## 🐳 Docker (2 API instances + NGINX load balancer)

```bash
cp .env.example .env     # set JWT_SECRET, MONGO_URI and optional keys
docker compose up -d --build
```

Open **http://localhost:8080**.

**Choosing the database** in `.env`:

| Option | `.env` |
|---|---|
| MongoDB Atlas | `MONGO_URI=mongodb+srv://...` (no local database container runs) |
| Bundled MongoDB container | `COMPOSE_PROFILES=local-db` and `MONGO_URI=mongodb://mongo:27017/repolens` |

```bash
docker compose logs -f api1 api2 gateway
docker compose down
```

**How the load balancer works** (`deploy/nginx/nginx.conf`):

- `least_conn` across `api1` and `api2`, with Docker DNS re-resolved every 5 s.
- Passive failover: a connection error or timeout takes an instance out for 30 s and the request is retried once on the other instance (never for POST/DELETE, never for app-level 502/503/504 such as "GitHub unavailable").
- On shutdown an API instance refuses new connections immediately and stays up 7 s (`SHUTDOWN_DRAIN_MS`) so NGINX drops it cleanly — measured **0 errors in 88,483 requests** while stopping an instance under load.
- `X-Forwarded-For` is overwritten by NGINX, so clients cannot spoof their IP to dodge rate limits.
- Hardened containers: read-only filesystem, all Linux capabilities dropped, `no-new-privileges`.

---

## 🧪 Testing

| Command | What it runs | Result |
|---|---|---|
| `npm run test:server` | Jest + Supertest unit & integration tests (needs MongoDB) | ✅ 167 / 167 |
| `npm run test:client` | Vitest + React Testing Library | ✅ 46 / 46 |
| `npm run test:e2e` | Playwright, desktop + mobile (`PW_CHANNEL=msedge` or `npx playwright install chromium`) | ✅ 10 / 10 |
| `npm run lint` | ESLint over the whole repo | ✅ clean |
| `npm run build` | Production build of the SPA | ✅ |
| `npm run test:lb` | Load-balancer checks against the Docker stack | ✅ 6 / 6, 10 runs in a row |
| `npm run test:load` | autocannon load test | see report |

**Load-balancer / load tests** use a mock GitHub/Gemini and the bundled MongoDB — never Atlas or the real APIs:

```bash
RATE_LIMIT_GENERAL_POINTS=1000000 RATE_LIMIT_ANALYSIS_POINTS=10 RATE_LIMIT_AUTH_POINTS=50 \
  docker compose -f docker-compose.yml -f docker-compose.test.yml --profile local-db up -d --build
npm run test:lb
LOAD_BASE_URL=http://localhost:8080 npm run test:load
```

Measured on one machine: 2 instances served **+49 % health checks** and **+53 % cached analyses** compared with 1 instance, and the shared rate limit admitted exactly 20 of 777 concurrent requests across both instances. Full numbers: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

---

## ⚙️ Configuration

<details>
<summary><b>Backend environment variables</b> (<code>server/.env</code>)</summary>

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enforces `JWT_SECRET`, secure cookies and HTTPS upstreams |
| `PORT` | `5000` | |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/repolens` | Atlas `mongodb+srv://` strings supported |
| `JWT_SECRET` | – | ≥ 32 chars, same on every instance. Required unless `NODE_ENV` is `development`/`test` |
| `JWT_EXPIRES_IN_SEC` | `604800` | 7 days |
| `COOKIE_SECURE` | `true` in production | `false` only for plain-HTTP setups on a non-localhost host |
| `CORS_ORIGINS` | `http://localhost:5173` | Extra allowed origins; same-origin is always allowed |
| `TRUST_PROXY` | (none) | Trusted proxy hops (`1` behind NGINX). `true` is rejected |
| `GITHUB_TOKEN` | – | Optional |
| `GITHUB_TIMEOUT_MS` / `GITHUB_MAX_RETRIES` / `GITHUB_MAX_CONCURRENCY` | `10000` / `2` / `8` | |
| `GEMINI_API_KEY` | – | Optional; enables AI |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any `generateContent` model |
| `GEMINI_TIMEOUT_MS` / `GEMINI_MAX_INPUT_CHARS` | `75000` / `24000` | Deadline includes one retry on Gemini overload |
| `CACHE_TTL_SEC` / `CACHE_STALE_RETENTION_SEC` / `AI_CACHE_TTL_SEC` | `1800` / `604800` / `86400` | |
| `RATE_LIMIT_<NAME>_POINTS` / `_DURATION_SEC` | | `GENERAL` 100/900 · `ANALYSIS` 20/900 · `AI` 5/60 · `AUTH` 5/900 · `LOGIN_ACCOUNT` 10/900 · `MUTATION` 60/900 |
| `SHUTDOWN_TIMEOUT_MS` / `SHUTDOWN_DRAIN_MS` | `10000` / `0` | Compose uses a 7000 ms drain |
| `INSTANCE_ID` / `EXPOSE_INSTANCE_ID` | `api-<pid>` / `false` | Instance header only for LB testing |
| `LOG_LEVEL` | `info` | `debug` · `info` · `warn` · `error` · `silent` |

`GITHUB_API_BASE_URL` / `GEMINI_API_BASE_URL` exist only for tests (mock upstream); leave them unset. In production they must be `https://` unless `ALLOW_INSECURE_UPSTREAM=true`.

Frontend (`client/.env`, optional): `VITE_API_PROXY_TARGET` (default `http://localhost:5000`). The frontend never holds secrets.

</details>

<details>
<summary><b>API reference</b></summary>

Success: `{ "success": true, "data": {}, "message": "..." }` · Failure: `{ "success": false, "message": "...", "code": "...", "requestId": "..." }`

| Method | Path | Body / query | Auth |
|---|---|---|---|
| GET | `/api/health` | – | – |
| GET | `/api/ready` | – (blocked at the gateway) | – |
| POST | `/api/repos/analyze` | `{ "url": "https://github.com/owner/repo" }` | optional |
| GET | `/api/repos/:owner/:repo` | `?refresh=true` (signed-in users, max once/min) | optional |
| POST | `/api/repos/parse` | `{ "url" }` → `{ owner, repo }` | – |
| GET | `/api/ai/status` | – | – |
| POST | `/api/ai/:owner/:repo` | `{ "action": "explain" \| "structure" \| "stack" \| "improvements" \| "readme" }` | optional |
| POST | `/api/auth/register` | `{ email, username, password }` | – |
| POST | `/api/auth/login` | `{ email, password }` | – |
| POST | `/api/auth/logout` | `{}` (signs out all devices) | cookie |
| GET | `/api/auth/me` | – | required |
| GET | `/api/saved` | `?page=1&limit=10` | required |
| GET | `/api/saved/check/:owner/:repo` | – | required |
| POST | `/api/saved` | `{ owner, repo, note? }` | required |
| DELETE | `/api/saved/:id` | – | required |
| GET | `/api/history` | `?page&limit` | required |
| DELETE | `/api/history/:id` · `/api/history` | – | required |

Mutating requests must be `Content-Type: application/json`. Rate-limited responses are `429` with `Retry-After` and `RateLimit-*` headers.

```bash
curl -s -X POST http://localhost:5000/api/repos/analyze \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://github.com/expressjs/express"}'
```

</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Symptom / code | Cause | Fix |
|---|---|---|
| `GITHUB_RATE_LIMITED` (503) | GitHub quota used up (60/h without token) | Set `GITHUB_TOKEN`; cached repos still load |
| `REPO_NOT_FOUND` (404) | Private, deleted or mistyped repo | Check the URL; private repos aren't supported |
| `RATE_LIMITED` (429) | RepoLens per-client limit | Wait for `Retry-After`, or raise `RATE_LIMIT_*` |
| `AI_NOT_CONFIGURED` (503) | No `GEMINI_API_KEY` | Add the key and restart |
| `AI_CONFIG_ERROR` | Invalid key, or model not available to your account | Check `GEMINI_API_KEY` / `GEMINI_MODEL` |
| `AI_UNAVAILABLE` / `AI_TIMEOUT` | Gemini overloaded or slow | Try again; `gemini-3.5-flash-lite` is the fastest option |
| `DATABASE_UNAVAILABLE` / `/api/ready` 503 | MongoDB unreachable | Check `MONGO_URI`; for Atlas, add your IP under **Network Access** |
| `CORS_NOT_ALLOWED` (403) | Browser origin not allowed | Add it to `CORS_ORIGINS` |
| API exits: `JWT_SECRET must be set` | Missing/short secret in production | Set a ≥ 32-char `JWT_SECRET` |
| Logged out on every instance switch | Instances use different `JWT_SECRET` | Use one shared secret |

</details>

---

## 🔒 Security highlights

- Strict GitHub URL parsing and a fixed upstream origin (SSRF-safe; redirects followed only on the same origin).
- README and AI output rendered through a sanitiser; AI answers can't load images or link outside github.com.
- Passwords hashed with bcrypt; httpOnly, `SameSite=Strict`, `Secure` session cookies; logout revokes all tokens.
- Rate limits per IP and per account, shared across instances; NoSQL-injection filters on every query.
- Prompt-injection defences for the AI: untrusted data wrapped in a random boundary.

Full review, findings and accepted risks: [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md).

---

## 📁 Project structure

```
repolens/
├─ client/        React SPA (pages, components, api, context, hooks, styles, tests)
├─ server/        Express API (config, controllers, middleware, models, routes, services, tests)
├─ deploy/        NGINX config + gateway Dockerfile
├─ e2e/           Playwright tests
├─ load-tests/    autocannon runner + recorded results
├─ scripts/       load-balancer verification
├─ tools/         mock GitHub/Gemini server (tests only)
├─ docs/          architecture, implementation plan, test report, security review
├─ docker-compose.yml · docker-compose.test.yml
└─ render.yaml    Render Blueprint (API) · client/vercel.json: Vercel config (SPA + /api rewrite)
```

## 📚 Documentation

| Document | Contents |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Design, data model, caching, auth, rate limiting, load balancing |
| [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) | Every test run with real numbers, and what was not verified |
| [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) | Threat model, review findings and fixes |
| [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) | Build plan and status |

## 🚢 Deployment

### Live setup: Vercel (frontend) + Render (API) + MongoDB Atlas

```mermaid
flowchart LR
    B[Browser] --> V[Vercel<br/>React SPA]
    V -- "/api/* rewrite" --> R[Render<br/>Express API]
    R --> M[(MongoDB Atlas)]
```

The browser only talks to the Vercel domain. [`client/vercel.json`](client/vercel.json) rewrites `/api/*` to the Render service, so API calls stay same-origin and the `SameSite=Strict` auth cookie works without frontend changes.

**1. MongoDB Atlas** — create a cluster and database user; under **Network Access** allow `0.0.0.0/0` (Render's free tier has no fixed outbound IP).

**2. Render (API)** — **New → Web Service**, connect the repo:

| Setting | Value |
|---|---|
| Language | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

Environment variables:

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `MONGO_URI` | Atlas `mongodb+srv://…/repolens?…` string |
| `JWT_SECRET` | ≥ 32 random characters |
| `CORS_ORIGINS` | The Vercel URL, e.g. `https://repolens-gules-two.vercel.app` (no trailing `/`) |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | Proxy hop count in front of the API (check the `ip` field in the logs) |
| `GITHUB_TOKEN`, `GEMINI_API_KEY` | Optional |

> Do not use `npm install && npm run build` on Render: with `NODE_ENV=production` dev dependencies (Vite) are skipped, and the API does not need the frontend build. [`render.yaml`](render.yaml) is an alternative Docker-based Blueprint.

**3. Vercel (frontend)** — **Add New → Project**, import the repo, set **Root Directory** to `client` (framework: Vite). No environment variables are needed. Set the `destination` in [`client/vercel.json`](client/vercel.json) to your Render URL.

**4.** Put the Vercel URL in `CORS_ORIGINS` on Render and redeploy. Every push to `main` redeploys both.

### Notes

- Serve the gateway over HTTPS; keep `COOKIE_SECURE=true`.
- Use an authenticated MongoDB (e.g. Atlas) and restrict its network access to your servers.
- Use one strong `JWT_SECRET` on all instances; rotating it logs everyone out.
- Keep `EXPOSE_INSTANCE_ID=false`; scale by adding `apiN` services and upstream entries.

---

<div align="center">

Built by **[dhanal-yuvraj](https://github.com/dhanal-yuvraj)** · ⭐ Star the repo if you find it useful

</div>
