# RepoLens — Test Report

All numbers below come from commands that were actually executed on 2026-12-15. Raw result files are in `load-tests/results/`. Anything that was **not** verified is listed explicitly in §9.

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 Pro (10.0.26300) |
| Node / npm | 22.15.0 / 11.5 |
| MongoDB (native tests) | Local MongoDB service on `127.0.0.1:27017` (one isolated database per test file) |
| Browser for E2E | Microsoft Edge via Playwright (`PW_CHANNEL=msedge`) — desktop + Pixel 7 emulation |
| Docker | **Docker Desktop on this machine is broken** (it crashes on start-up: it cannot remove a stale `Docker\run\dockerInference` file and offers "reset to factory defaults"). I did **not** reset it, because that would delete the user's images/containers/volumes. All Docker tests ran on the native Docker Engine 29.7.2 inside the existing WSL distro `Ubuntu-22.04` (8 vCPU, ~6 GB RAM), reached from Windows through WSL port forwarding. |
| Docker CLI config | The WSL user's `~/.docker/config.json` points at Docker Desktop's Windows credential helper, which cannot run inside WSL. Builds used `DOCKER_CONFIG=/tmp/repolens-docker` (an empty config); the user's config was not modified. |

## 2. Summary

| Check | Command | Result |
|---|---|---|
| Lint (whole repo) | `npm run lint` | **clean** (0 errors, 0 warnings) |
| Backend unit + integration | `npm run test:server` | **167 / 167 passed**, 13 suites (163 at first delivery + 4 Gemini retry tests) |
| Frontend component tests | `npm run test:client` | **46 / 46 passed**, 5 files |
| Production build | `npm run build` | **OK** (details §5) |
| End-to-end | `PW_CHANNEL=msedge npm run test:e2e` | **10 / 10 passed** (52.9 s) |
| Dependency audit (runtime) | `npm audit --omit=dev` in `server/` and `client/` | **0 vulnerabilities** in both |
| Real GitHub smoke test | API against `api.github.com`, without and with a token | **OK** (§7) |
| Docker Compose stack | `docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build` | all 5 containers **healthy** |
| Load-balancer test | `npm run test:lb` | **6 / 6 checks passed in 10 / 10 consecutive runs** (§6) |
| Load tests | `npm run test:load` | native 1 instance, Docker 1 instance, Docker 2 instances (§8) |
| Real Gemini API | all 5 AI actions through the API | **OK**, 3.0–5.0 s each with `gemini-3.5-flash-lite` (§7a) |

## 3. Backend tests (Jest + Supertest)

13 suites, 167 tests, against a real local MongoDB. GitHub and Gemini are replaced by injected `fetch` mocks (tests only).

- **Unit**: URL/owner/repo validation (SSRF-style URLs, credentials, ports, control characters, `%2e%2e`), config parsing (`TRUST_PROXY=true` rejected, JWT secret rules, HTTPS-only upstreams in production), GitHub client (fixed origin, retries only for network/5xx, rate-limit mapping), GitHub normalisers (avatar/host allowlists, README decoding and truncation), Gemini service (prompt boundary, error mapping).
- **Integration**: health/ready; analysis (all sections, cache hit, expired cache refresh, stale fallback, partial failures, 404/empty repos, concurrent de-duplication); auth (cookie flags, bcrypt, logout revocation, NoSQL-injection attempts, expired/deleted-user tokens); saved repos and history (ownership scoping, pagination, idempotent save); rate limiting (headers, 429 + `Retry-After`, separate limiters, `X-Forwarded-For` ignored without trusted proxy, fail-closed); AI (not-configured state, caching, error mapping); security (CORS allowlist + same-origin, JSON-only mutations, body limits, helmet headers, oversized/malformed input).
- **Added after the independent review** (`tests/integration/hardening.test.js`, 12 tests): same-origin redirect followed / cross-origin redirect refused; a rate-limited 403 is an error even where 403 is an allowed status; partial refresh keeps previous sections; anonymous `?refresh=true` ignored; signed-in refresh throttled; per-account login lock-out (and reset on success, other accounts unaffected); DB failure during session check → 503 without clearing the cookie; AI requests also consume the analysis limit.
- Two weak tests were strengthened: the concurrency test now also asserts that all three concurrent responses came from the same live fetch (`meta.cached === false`), and the history tests poll instead of sleeping 100 ms.

## 4. Frontend tests (Vitest + React Testing Library)

5 files, 46 tests: URL parsing helpers, landing page and search validation, analysis page (loading skeleton, stats, error/rate-limit/GitHub-quota states, stale banner, safe README rendering with scripts/handlers/`javascript:` links stripped, file tree, tabs, AI not-configured and success states), auth forms and protected routes, saved/history pages.

Added after the review: AI output never loads images and only links to `github.com` (other links render as text); sections that failed to load show "could not be loaded" instead of an empty state.

Note: one run had the first test of `analysis.test.jsx` exceed the default 5 s timeout (5.35 s) because it pays for lazy-loading the route chunk; it passed on immediate re-runs. The per-test timeout was raised to 10 s in `client/vite.config.js`; all later runs passed.

## 5. Build

`npm run build` (Vite 8):

| Chunk | Size | gzip |
|---|---|---|
| `index-*.js` (app shell, router, auth) | 279.83 kB | 89.24 kB |
| `AnalysisPage-*.js` (lazy; Markdown stack) | 373.10 kB | 108.41 kB |
| `index-*.css` | 21.82 kB | 5.21 kB |
| other lazy pages | 0.8–2.7 kB each | |

## 6. Load balancing (Docker Compose: NGINX + 2 API instances + MongoDB + mock upstream)

The test overlay points both APIs at the local mock upstream (no real GitHub/Gemini calls) and enables `X-Instance-Id` so the test can see which instance answered. `scripts/lb-test.js` checks:

1. **Distribution** — 30 requests through NGINX: **15 × api1, 15 × api2**.
2. **Shared session** — register on one instance, then 12 × `/api/auth/me`: **6 served by each instance, all 200** (stateless JWT, users in shared MongoDB).
3. **Shared rate limit** — analysis limit 10: exactly **10 accepted (5 per instance), next 3 → 429** with `Retry-After: 900`, rejected by both instances → the counter is shared in MongoDB, not per process.
4. **Failover under load** — 10 concurrent clients keep sending requests while `docker compose stop api1` runs (asynchronously, so traffic never pauses); every non-200 is counted.
5. **Steady state with api1 down** — 20/20 requests 200, all from api2.
6. **Recovery** — after `start api1`, traffic is balanced again (10/10).

Extra checks done by hand: `/api/ready` through the gateway → **403**; API responses carry exactly one `X-Frame-Options` (no duplicate NGINX headers); SPA responses carry CSP, `Permissions-Policy`, `Referrer-Policy`, `X-Frame-Options`.

### Failover tuning — what was measured

The first versions of the config were **not** error-free. Measured progression (failover check, requests sent after the stop command):

| Config | Runs | Non-200 during failover |
|---|---|---|
| Original: `max_fails=3 fail_timeout=10s`, connect timeout 3 s, DNS `valid=10s`, no drain | 1 | run aborted on a **504**; gateway log: three 3 s connect timeouts to the stopped container's stale IP |
| connect timeout 1 s, DNS `valid=5s` | 3 | 0, 0, **2 × 504** (of 3,248) |
| + `max_fails=1` | 5 | 0, 0, 0, **5 × 504** (of 3,186), 0 |
| + API drain on SIGTERM (`SHUTDOWN_DRAIN_MS=7000`), test fixed to keep traffic flowing during the stop | 8 | 5 runs 0, 3 runs **1 × 504** each (of ~8,800) |
| **Final**: + `fail_timeout=30s` | **10** | **0 in every run — 0 of 88,483 requests**; max latency 126 ms |

Cause: a stopped container's IP does not refuse connections, it stops answering, and NGINX keeps the stale IP until it re-resolves DNS; a retry that coincides with the peer-list update can end as 504. The final design avoids hitting the stale IP at all (details in `docs/ARCHITECTURE.md` §9). The intermediate rows were read from console output; only the 10 final runs are kept as files (`load-tests/results/lb-results-run1.json` … `run10.json`).

**Limit of this evidence**: 10 runs on one machine with `docker compose stop`. A hard crash (`docker kill`, kernel OOM) skips the drain; then the 1 s connect timeout and retry still apply, but the residual 504 window seen above (≈0.01–0.16 %) can return. Not tested: network partitions, NGINX itself failing (single gateway).

### Browser check through the gateway

In the built-in browser at `http://localhost:8080` (Compose default `COOKIE_SECURE=true`): registration redirected to the dashboard, `/api/auth/me` returned 200, and `document.cookie` did not contain the session cookie (httpOnly). This confirms browsers accept the Secure cookie on `http://localhost`.

## 7. Real GitHub smoke test

Native API, no `GITHUB_TOKEN` (60 requests/hour):

- `sindresorhus/is` → full analysis, 23 tree entries, 30 commits shown (100 sampled for activity), no warnings; second call served from cache.
- `zeit/next.js` → GitHub answers with a 301; the client followed the same-origin redirect and returned **`vercel/next.js`**, tree capped at 5,000 entries, no warnings.
- Earlier smoke test also confirmed: SSRF-style URL rejected (`NOT_GITHUB_URL`), rate-limit headers present, `/api/health` and `/api/ready` OK.
- With a fine-grained `GITHUB_TOKEN` (public repositories, read-only) in `server/.env`: GitHub's `/rate_limit` returned a core limit of 5,000, and an analysis of `vitejs/vite` through RepoLens reported `meta.githubRateLimit.limit = 5000`.

## 7a. Real Gemini API (added after the first delivery)

Tested on 2026-12-15 with a real Gemini API key, the server started as `npm run dev` starts it (`node --env-file-if-exists=.env`).

**Problems found and fixed:**

1. The original default model `gemini-2.5-flash` is refused for new accounts (404: "no longer available to new users"). The models available to the key were listed via `GET /v1beta/models`.
2. `gemini-3.5-flash` worked but was overloaded at test time. On RepoLens's real prompt (~25,700 characters, ~7,800 input tokens) it took **61.6 s and 65.8 s** with default thinking (~1,000 thought tokens), 22.7 s with `thinkingLevel: low` and 87.9 s with `minimal`, and intermittently returned **503 "high demand"**. Through the API, two requests failed at the 75 s deadline.
3. `gemini-3.5-flash-lite` (the model Google's 404 message recommends) answered the same prompt in **3.4 s** (default) and 3.1 s (minimal thinking) with comparable output length (~500 tokens).
4. The local `server/.env` pinned `GEMINI_TIMEOUT_MS=30000` (copied from the old example), overriding the new default.

**Changes:** default model → `gemini-3.5-flash-lite`; `GEMINI_TIMEOUT_MS` default 30 s → 75 s (below the frontend's 90 s and NGINX's 95 s); one retry on Gemini 500/503 within the same deadline (not on timeouts or 4xx; skipped when < 10 s remain), covered by 4 new unit tests.

**Result through the RepoLens API** (`sindresorhus/is`, uncached):

| Action | Result | Time | Output |
|---|---|---|---|
| explain | ok | 4,992 ms | 2,818 chars |
| structure | ok | 3,020 ms | 1,652 chars |
| stack | ok | 3,676 ms | 2,385 chars |
| improvements | ok | 3,754 ms | 2,266 chars |
| readme | ok | 3,003 ms | 1,278 chars |
| 6th request in the same minute | 429 `RATE_LIMITED` (AI limit 5/min) | 395 ms | – |

Not verified: answer *quality* was not systematically evaluated (spot-checked only); latency depends on Google's load at the time; the AI tab in the browser was exercised with the mock (E2E), the live model only through the API.

## 7b. MongoDB Atlas (added after the first delivery)

Tested on 2026-12-15 against a MongoDB Atlas cluster (MongoDB 8.0, `mongodb+srv://`, TLS).

- **`npm run dev` setup** (`MONGO_URI` in `server/.env`): connected in 4.4 s; `/api/ready` reported the database up; register → me → analyze (3.2 s, then served from the Atlas cache) → save → history → logout → login all succeeded. Collections and indexes were created on Atlas: unique `email`, unique per-user saved/history keys, TTL on `cacheentries.purgeAt` and `rate_limits.expire`.
- **Docker setup** (`MONGO_URI` in the root `.env`, bundled `mongo` service not started): both API instances reported the database up; register, 10 × `/auth/me` across both instances (10/10), analyze, save and a live AI call succeeded through the gateway. WSL then restarted the containers; afterwards the same account logged in and its saved repo, history and cached analysis were still there — the data lives in Atlas, not in a container.
- Test accounts created for these checks were deleted from Atlas afterwards.
- The load-balancer test still runs on the bundled MongoDB (`--profile local-db`), never on Atlas: re-run after this change, **6/6 checks passed**, 0 non-200 of 7,070 requests during failover.

Not verified: Atlas under load (load tests deliberately avoid the free tier), Atlas failover/elections, behaviour when the client IP is not on the Atlas access list beyond the expected `DATABASE_UNAVAILABLE`.

## 8. Load tests (autocannon, 10 s per step, results in `load-tests/results/`)

All load tests used the mock upstream with cached analyses, so they measure RepoLens (Express, rate limiters in MongoDB, cache reads, NGINX) and not GitHub. The load generator ran on the same machine as the servers, so absolute numbers are machine-bound; compare rows with each other, not with other hardware.

**A. Native, single instance, no NGINX** (`load-single-instance-native.json`)

| Scenario | Conn. | Req/s | Avg ms | p50 | p99 | Max | Errors / non-2xx |
|---|---|---|---|---|---|---|---|
| health | 10 | 596 | 16.2 | 14 | 67 | 179 | 0 / 0 |
| health | 25 | 757 | 32.5 | 32 | 75 | 209 | 0 / 0 |
| health | 50 | 852 | 58.2 | 59 | 154 | 246 | 0 / 0 |
| analysis (cached) | 10 | 125 | 79.9 | 78 | 127 | 228 | 0 / 0 |
| analysis (cached) | 25 | 154 | 160.8 | 161 | 221 | 338 | 0 / 0 |
| analysis (cached) | 50 | 142 | 347.0 | 335 | 528 | 571 | 0 / 0 |

**B. Docker, NGINX + 1 instance** (api2 stopped; `load-docker-1-instance.json`)

| Scenario | Conn. | Req/s | Avg ms | p50 | p99 | Max | Errors / non-2xx |
|---|---|---|---|---|---|---|---|
| health | 10 | 441 | 22.2 | 19 | 55 | 147 | 0 / 0 |
| health | 25 | 485 | 51.0 | 47 | 108 | 590 | 0 / 0 |
| health | 50 | 487 | 101.9 | 94 | 218 | 2,165 | 0 / 0 |
| analysis (cached) | 10 | 104 | 95.5 | 93 | 161 | 326 | 0 / 0 |
| analysis (cached) | 25 | 115 | 216.2 | 210 | 417 | 994 | 0 / 0 |
| analysis (cached) | 50 | 111 | 441.0 | 415 | 2,058 | 2,833 | 0 / 0 |

**C. Docker, NGINX + 2 instances** (`load-docker-2-instances.json`)

| Scenario | Conn. | Req/s | Avg ms | p50 | p99 | Max | Errors / non-2xx |
|---|---|---|---|---|---|---|---|
| health | 10 | 558 | 17.4 | 16 | 45 | 115 | 0 / 0 |
| health | 25 | 728 | 33.8 | 30 | 90 | 338 | 0 / 0 |
| health | 50 | 725 | 68.4 | 57 | 224 | 961 | 0 / 0 |
| analysis (cached) | 10 | 144 | 69.2 | 66 | 117 | 253 | 0 / 0 |
| analysis (cached) | 25 | 151 | 163.6 | 154 | 315 | 449 | 0 / 0 |
| analysis (cached) | 50 | 170 | 291.4 | 279 | 550 | 776 | 0 / 0 |

For B and C the analysis limit was raised to 10,000,000 for the duration of the run (environment override) so the limiter does not reject the load; the limiter still ran on every request.

**Comparison B → C (same path, same host)** at 50 connections: health **487 → 725 req/s (+49 %)**, cached analysis **111 → 170 req/s (+53 %)**, analysis p99 **2,058 → 550 ms**. Scaling is below 2× because the load generator, NGINX, both APIs and MongoDB share the same 8 vCPUs, and Windows→WSL port forwarding adds overhead (native A is faster than Docker B for the same reason).

**D. Rate limit under concurrency** (`load-docker-ratelimit-20.json`): default analysis limit 20 / 15 min, 50 connections for 5 s through both instances. autocannon recorded **19 × 200 and 707 × 429**; the script's warm-up request (sent before autocannon starts) was the 20th accepted request. The gateway log shows exactly **20 × 200, 709 × 429** and 71 × 499 (requests still in flight when the 5 s window closed). The MongoDB counter reached 777. → **No over-admission across two instances under 50 concurrent connections.**

## 9. Not verified / limitations of the testing

- **Real Gemini API**: tested live through the API after the first delivery (§7a). E2E, Docker and load tests still use the mock, so the live model was not exercised in the browser or under load. Gemini latency varies strongly with Google's load (measured 3 s to 88 s depending on model).
- **Real GitHub**: smoke-tested only (unauthenticated, two repositories, §7). Load and LB tests use the mock upstream to avoid hitting GitHub's quota. With a `GITHUB_TOKEN`, only the higher quota was verified (§7), not sustained use.
- **Docker Desktop**: not used (broken on this machine, see §1). The same Compose files ran on Docker Engine 29.7.2 in WSL; Docker Desktop itself was not repaired or reset.
- **TLS**: the stack serves HTTP on localhost; no HTTPS deployment was tested.
- **MongoDB replica sets / outages**: tests use a single local MongoDB. The insurance (in-memory) limiter and 503 mapping are covered by tests with a simulated failure, not by killing a real MongoDB under load.
- **Browsers**: E2E ran in Edge (Chromium) only — desktop and mobile emulation. Firefox and Safari were not tested.
- Load numbers come from one machine with the load generator co-located; they are relative, not capacity guarantees.
