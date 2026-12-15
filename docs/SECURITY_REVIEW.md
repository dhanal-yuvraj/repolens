# RepoLens — Security Review

## 1. How the review was done

- **Lead self-review** while building (threat model below).
- Later change (Gemini model/timeout/retry, TEST_REPORT §7a) was not re-reviewed by the independent agents; it adds no new input paths: the key stays server-side in a header, and the retry reuses the same request.
- **Two independent reviews** by separate Claude subagents, run on 2026-12-15: one focused on security, one on QA/architecture/correctness. Each got the code and the original requirements, not the lead's conclusions, and reported findings with file references. Both agents were automated reviewers of the same model family as the lead; **no human security review has taken place**.
- Every finding was triaged below as **fixed** (with a regression test where testable), **accepted** (documented risk), or **deployment** (an operator's responsibility).
- Tooling: `npm audit --omit=dev` → **0 vulnerabilities** in `server/` and `client/`. The full audit (dev dependencies included) reports a moderate advisory in `glob` pulled in by Jest; it affects only the test toolchain (CLI usage), not the shipped app.

## 2. Threat model (summary)

| Asset / entry point | Threats considered | Main controls |
|---|---|---|
| Repo URL input | SSRF, path traversal, request smuggling into the GitHub API | Strict parser (only `github.com`/`www.github.com`, no credentials/ports/control chars/backslashes/encoded dots), owner/repo regex, server-built paths, fixed upstream origin re-checked per request, same-origin-only redirects |
| GitHub / README / AI content | Stored/reflected XSS, tracking pixels, phishing links | `rehype-sanitize` allowlist, URL filter (http/https/mailto/anchors only), `referrerPolicy=no-referrer` on images, AI output in restricted mode (no images, only github.com links), CSP at the gateway |
| AI prompt | Prompt injection from repository content | Random per-request data boundary, system instruction marks data untrusted, task restated after data, output labelled unverified, no tools/actions available to the model |
| Accounts | Credential stuffing, brute force, session theft, CSRF, enumeration | bcrypt (12), per-IP and per-account limiters, httpOnly + SameSite=Strict + Secure cookie, `tokenVersion` revocation, JSON-only mutations, equalised login errors/timing |
| Mongo queries | NoSQL injection (`$gt`, `$where`) | `sanitizeFilter`, `strictQuery`, `query parser: simple`, validators that require strings |
| Rate limiting | Bypass via spoofed `X-Forwarded-For`, per-instance counters | `trust proxy` off by default, `TRUST_PROXY=true` refused, NGINX overwrites XFF, Mongo-backed shared counters, fail-closed |
| Secrets | Leakage to client/logs | Keys only in server env; Gemini key sent as header (not URL); logs never include tokens/bodies; no secret in the frontend bundle |
| Infrastructure | Lateral movement, container escape | Mongo on internal network without published port, read-only API rootfs, `cap_drop: ALL`, `no-new-privileges`, `/api/ready` not exposed at the edge |

## 3. Findings from the independent reviews and their status

### Fixed

| # | Severity | Finding | Fix | Test |
|---|---|---|---|---|
| 1 | High | NGINX retried app-level 502/503/504 (`proxy_next_upstream … http_502 http_503 http_504`): "GitHub unavailable" responses were retried on the other instance (double upstream calls) and healthy instances were marked failed | `proxy_next_upstream error timeout` only | LB test §6 of TEST_REPORT |
| 2 | High | Public fallback JWT secret when `JWT_SECRET` was missing outside production | Missing secret is fatal unless `NODE_ENV` is `development`/`test`; there a **random per-process** secret is used. Secrets < 32 chars are rejected everywhere | config unit tests |
| 3 | Medium | Rate-limited 403 on endpoints where 403 is an allowed answer (contributors) was treated as "too large to list", hiding quota exhaustion | Rate-limit 403/429 always throws `GITHUB_RATE_LIMITED` | `hardening.test.js` |
| 4 | Medium | Renamed/transferred repos (GitHub 301) failed because redirects were rejected | Manual redirect following, same origin only, max 2; cross-origin redirect → error | `hardening.test.js`; real `zeit/next.js` → `vercel/next.js` |
| 5 | Medium | Any DB error during session check cleared the auth cookie (logging users out during a Mongo blip) | Only invalid/expired/revoked tokens clear the cookie; DB errors → 503 `DATABASE_UNAVAILABLE` | `hardening.test.js` |
| 6 | Medium | A partially failed refresh overwrote good cached sections with empty ones | `mergeWithPrevious` keeps previous data for failed sections (`servedFromCache`) | `hardening.test.js` |
| 7 | Medium | AI insights computed from partial/stale analyses were cached for 24 h | Max 5 min TTL in that case | – (code path) |
| 8 | Medium | Mongoose buffered commands for 10 s when the DB was down | `bufferTimeoutMS: 3000`; buffering/connection errors mapped to 503 | network-error case in `hardening.test.js`; buffering timeout itself not tested |
| 9 | Medium | Anonymous users could force `?refresh=true` and drain the GitHub quota | Refresh only for signed-in users, max once per 60 s per repo | `hardening.test.js` |
| 10 | Medium | AI endpoint could trigger an analysis without consuming the analysis limit | AI route also applies the analysis limiter | `hardening.test.js` |
| 11 | Medium | No per-account limit: credential stuffing from many IPs bypassed the per-IP login limit | `loginAccount` limiter (10 failed logins / 15 min per email, checked before the password, reset on success) | `hardening.test.js` |
| 12 | Medium | AI output could render images (beacon) and arbitrary links (phishing) | Restricted Markdown mode: images shown as `[image: alt]`, only `https://github.com` links clickable | `analysis.test.jsx` |
| 13 | Medium | Compose defaulted to `COOKIE_SECURE=false` | Default `true` (browsers accept Secure cookies on `http://localhost`) | verified in a browser through the gateway |
| 14 | Medium | Compose: Mongo shared a network with the gateway; containers not hardened | `edge` + internal `data` networks; API read-only rootfs, `cap_drop: ALL`, `no-new-privileges` | stack started healthy; LB tests pass |
| 15 | Low | NGINX `add_header` inheritance: SPA locations lost some headers; API responses got duplicate `X-Frame-Options` | Headers set per location, none added on `/api/`; Helmet uses `frameguard: deny` | checked with curl |
| 16 | Low | `/api/ready` (dependency state) public through the gateway | `deny all` at NGINX (403) | checked with curl |
| 17 | Low | Production could point to `http://` upstreams | HTTPS required in production unless `ALLOW_INSECURE_UPSTREAM=true` | config unit tests |
| 18 | Low | Frontend: a slow earlier analysis request could overwrite a newer one | Each load aborts the previous request (`AbortController` ref) | – (button is disabled while refreshing, so not reproducible from the UI; defensive) |
| 19 | Low | UI showed "no data" for sections that actually failed to load | "could not be loaded" vs "previous snapshot" messages | `analysis.test.jsx` |
| 20 | Low | ARIA `tree`/`treeitem` roles without the required keyboard pattern | Plain nested lists with labelled buttons | E2E updated |
| 21 | Low | README truncation could cut a multi-byte character; tree fetched by branch name (ambiguous with slashes) | Trim trailing U+FFFD; tree fetched by head commit SHA | unit tests; real GitHub smoke |
| 22 | Low | Weak tests (concurrency asserted only upstream call count; history waited with `sleep`) | Stronger assertions, polling | – |
| 23 | Low | Dead code (`AuthContext.refresh`) | Removed | – |

### Accepted risks (documented, not changed)

| Finding | Why accepted |
|---|---|
| Registration reveals whether an email is already registered (`EMAIL_TAKEN`) | Normal UX for a sign-up form; mitigated by the per-IP auth limiter (5 / 15 min). Removing it would need email verification, which is out of scope. |
| Logout revokes **all** sessions of the user (single `tokenVersion`) | Simpler and safer than per-device sessions; documented as "logout from all devices". |
| Per-instance in-memory state: in-flight request de-duplication and last-seen GitHub quota | Correctness does not depend on it; across instances the Mongo cache de-duplicates after the first write. Worst case: a few duplicate GitHub calls on a cold cache. |
| README images load from third-party hosts (privacy: the host sees the visitor's IP) | Same behaviour as github.com; `referrerPolicy=no-referrer` and `loading=lazy` are set; CSP limits images to https. |
| `style-src 'unsafe-inline'` in the CSP | Needed for inline `style` used by charts/progress bars; scripts remain `'self'` only. |
| HSTS header from Helmet is sent over plain HTTP locally | Browsers ignore HSTS over HTTP; correct once TLS is in front. |

### Deployment responsibilities (not solvable in code here)

- **MongoDB authentication**: the bundled Compose MongoDB (profile `local-db`) has **no authentication**; it is isolated on an internal network with no published port. The recommended setup is MongoDB Atlas (authenticated, TLS), which the app now supports in both `npm run dev` and Docker via `MONGO_URI`. Restrict the Atlas **Network Access** list to the servers that run the API, and use a database user limited to the `repolens` database.
- **TLS** in front of the gateway.
- **Single gateway**: NGINX is a single point of failure in this Compose setup.
- Keep `EXPOSE_INSTANCE_ID=false`, set a strong shared `JWT_SECRET`, keep `GITHUB_API_BASE_URL`/`GEMINI_API_BASE_URL` unset.

## 4. Residual risks

- Prompt injection cannot be fully prevented: a malicious README can still influence the *text* of an AI answer. The model has no tools, cannot reach other data, and its output cannot load resources or offer non-GitHub links, so impact is limited to misleading text, which is labelled as unverified AI output.
- Hard-crash failover: with `docker kill`/OOM the API cannot drain; a small window of 504s on in-flight retries is possible (measured ≈0.01–0.16 % of requests during the stop before the drain fix; see TEST_REPORT §6).
- The reviews were automated (AI) reviews. A human review and a dynamic scan (e.g. OWASP ZAP) are recommended before production.
