# RepoLens — Implementation Plan

Status legend: `[x]` done and verified, `[~]` implemented but only partially verified, `[ ]` not done.
The final status of every item is recorded in `docs/TEST_REPORT.md`.

## Phase 1 — Inspect

- `D:\Projects` contained unrelated projects only. RepoLens was created as a new folder (`repolens/`), so no existing work could be overwritten.
- Tooling found: Node 22.15, npm 11.5, Docker 29.5 + Compose v5 (Docker Desktop daemon initially stopped), MongoDB 8.2 running locally as a Windows service, git 2.49.
- Package versions were checked with `npm view` before use (Express 5, Mongoose 9, rate-limiter-flexible 11, Vite 8, React 19, React Router 7, Vitest 5, Jest 30). The `RateLimiterMongo` source was read to confirm how it accepts a client (`storeClient` + `dbName`) and how `insuranceLimiter` behaves.

## Phase 2 — Architecture (details in `ARCHITECTURE.md`)

| Area | Decision |
|---|---|
| Layout | npm workspaces: `server/` (Express, CommonJS), `client/` (Vite + React). Root scripts orchestrate both. |
| Auth | bcrypt (cost 12) password hashes, JWT (HS256) in an `httpOnly`, `SameSite=Strict` cookie. `tokenVersion` on the user lets logout revoke all outstanding tokens, so instances stay stateless. |
| CSRF | SameSite=Strict cookie + state-changing routes require `Content-Type: application/json` (cannot be sent cross-site without a CORS preflight, which the strict allowlist rejects). |
| GitHub | One service, fixed origin from server config. Users only ever supply `owner`/`repo`, validated against GitHub's naming rules. Timeouts, bounded retries with exponential backoff (5xx / network only), semaphore for concurrency, rate-limit headers parsed and surfaced. |
| Cache | `AnalysisCache` collection in MongoDB keyed by `owner/repo` (lower-cased) with `fetchedAt`, `expiresAt`, and a TTL index on `purgeAt`. Fresh → serve; expired → refresh; refresh fails → serve stale with `meta.stale = true`. In-process de-duplication of concurrent identical refreshes. |
| AI | Gemini REST API called from the backend only. Prompts bound repository content inside delimiters and instruct the model to treat it as untrusted data. Input size capped. Responses cached in MongoDB. Missing key → `AI_NOT_CONFIGURED` state. |
| Rate limiting | `rate-limiter-flexible` `RateLimiterMongo` (shared collection) for general / analysis / AI / auth limiters. Keyed by user id when authenticated (AI, analysis) or by client IP derived via a documented `trust proxy` setting. Store failure → per-process `RateLimiterMemory` insurance limiter with the same limits (never unlimited). |
| Load balancing | NGINX gateway (`least_conn`) in front of two API containers, passive failure handling (`max_fails`/`fail_timeout`, `proxy_next_upstream`), gateway also serves the built SPA. |
| Ops | `/api/health` (liveness) and `/api/ready` (Mongo ping + draining state), structured JSON logs with request IDs, graceful shutdown on SIGTERM/SIGINT. |

## Phase 3 — Backend
- [x] Config, logger, error classes, response helpers
- [x] Models: User, SavedRepo, AnalysisHistory, AnalysisCache
- [x] GitHub service + analysis service + cache
- [x] Gemini service
- [x] Auth, saved, history, repo, AI routes
- [x] Rate limiters, security middleware, health/ready
- [x] Jest + Supertest test suite (GitHub & Gemini mocked)

## Phase 4 — Frontend
- [x] Routing, auth context, API client
- [x] Landing, Analysis, Login, Register, Dashboard, Saved, History, Not Found
- [x] Components: tree, languages, contributors, commits, README, AI panel, states
- [x] Vitest + React Testing Library tests

## Phase 5 — Infrastructure
- [x] API Dockerfile, gateway multi-stage Dockerfile, NGINX config, docker-compose
- [x] Mock upstream (GitHub + Gemini) for E2E, load and LB tests only
- [x] Load-balancer verification script, autocannon load-test script

## Phase 6 — Independent review
- [x] Separate subagents (security, QA/architecture) reviewed the code without being given the lead's conclusions. 23 findings fixed, 6 accepted and documented — see `SECURITY_REVIEW.md`.

## Phase 7/8 — Test, debug, deliver
- [x] Lint, unit/integration (163), frontend (46), E2E (10), build, Docker Compose LB tests (10 consecutive passing runs) and load tests run; real output recorded in `TEST_REPORT.md`.
- [x] Failover tuned by measurement (NGINX `max_fails=1 fail_timeout=30s`, 1 s connect timeout, API drain on SIGTERM).
