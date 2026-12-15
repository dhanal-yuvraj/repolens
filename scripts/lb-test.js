'use strict';

/**
 * Load-balancer verification against the Docker Compose stack started with the
 * test overlay (mock upstream, EXPOSE_INSTANCE_ID=true):
 *
 *   docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
 *   node scripts/lb-test.js
 *
 * Checks: (1) both API instances receive traffic through NGINX, (2) auth state
 * in MongoDB works on either instance, (3) the analysis rate limit is shared
 * across instances, (4) traffic fails over when one instance is stopped.
 */
const { exec, execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const BASE = (process.env.LB_BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const COMPOSE = process.env.COMPOSE_CMD || 'docker compose -f docker-compose.yml -f docker-compose.test.yml --profile local-db';
const results = { base: BASE, startedAt: new Date().toISOString(), checks: [] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function record(name, pass, details) {
  results.checks.push({ name, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`);
  console.log(`      ${JSON.stringify(details)}`);
}

async function call(pathname, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Gateway error pages (502/504) are HTML: keep a snippet instead of crashing.
    parsed = { nonJson: text.replace(/\s+/g, ' ').slice(0, 120) };
  }
  return { status: res.status, instance: res.headers.get('x-instance-id'), headers: res.headers, body: parsed };
}

function tally(list) {
  return list.reduce((acc, r) => ({ ...acc, [r]: (acc[r] || 0) + 1 }), {});
}

async function waitHealthy(service, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const out = execSync(`${COMPOSE} ps --format "{{.Service}} {{.Health}}"`, { encoding: 'utf8' });
    if (out.split('\n').some((l) => l.trim() === `${service} healthy`)) return true;
    await sleep(1000);
  }
  return false;
}

/** Wait until the gateway is actually routing to every instance (NGINX re-resolves DNS and
 * un-marks failed peers asynchronously, so "container healthy" is not enough). */
async function waitInRotation(instances = ['api1', 'api2'], timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const seen = new Set();
    for (let i = 0; i < 6; i += 1) seen.add((await call('/api/health')).instance);
    if (instances.every((x) => seen.has(x))) return true;
    await sleep(1000);
  }
  return false;
}

async function main() {
  if (!(await waitInRotation())) console.warn('WARNING: not all instances are in rotation before the test');
  // 1. Distribution across instances
  const health = [];
  for (let i = 0; i < 30; i += 1) health.push((await call('/api/health')).instance);
  const dist = tally(health);
  record('NGINX routes requests to both API instances', Boolean(dist.api1 && dist.api2), { requests: 30, distribution: dist });

  // 2. Shared state: register via one instance, use the session on both.
  const email = `lb-${Date.now()}@example.com`;
  const reg = await call('/api/auth/register', { method: 'POST', body: { email, username: 'lbtester', password: 'password123' } });
  const cookie = (reg.headers.get('set-cookie') || '').split(';')[0];
  const meCalls = [];
  for (let i = 0; i < 12; i += 1) meCalls.push(await call('/api/auth/me', { cookie }));
  const meOk = meCalls.every((r) => r.status === 200 && r.body.data.user.email === email);
  record('Session created on one instance is valid on both (shared MongoDB, stateless JWT)', reg.status === 201 && meOk && new Set(meCalls.map((r) => r.instance)).size === 2, {
    registeredOn: reg.instance,
    meServedBy: tally(meCalls.map((r) => r.instance)),
  });

  // 3. Shared rate limit: the analysis budget must be consumed across both instances.
  const repoPath = `/api/repos/lbcheck/repo-${Date.now()}`;
  const first = await call(repoPath);
  const limit = Number(first.headers.get('ratelimit-limit'));
  const remainingAfterFirst = Number(first.headers.get('ratelimit-remaining'));
  const rl = [first];
  for (let i = 0; i < remainingAfterFirst + 3; i += 1) rl.push(await call(repoPath));
  const ok = rl.filter((r) => r.status === 200);
  const limited = rl.filter((r) => r.status === 429);
  const okInstances = tally(ok.map((r) => r.instance));
  const limitedInstances = tally(limited.map((r) => r.instance));
  record('Analysis rate limit is shared across instances (MongoDB-backed limiter)',
    ok.length === remainingAfterFirst + 1 && limited.length === 3 && Object.keys(okInstances).length === 2 && limited.every((r) => Number(r.headers.get('retry-after')) > 0),
    { limitHeader: limit, remainingBeforeTest: remainingAfterFirst + 1, accepted: ok.length, rejected429: limited.length, acceptedBy: okInstances, rejectedBy: limitedInstances, retryAfter: limited[0]?.headers.get('retry-after') });

  // 4a. Failover under load: 10 concurrent clients keep sending requests while api1
  // is stopped. Every non-200 response is counted and reported (not hidden).
  const live = [];
  let stopLoad = false;
  const worker = async () => {
    while (!stopLoad) {
      const t0 = Date.now();
      try {
        const r = await call('/api/health');
        live.push({ status: r.status, instance: r.instance, ms: Date.now() - t0 });
      } catch (err) {
        live.push({ status: 'network-error', instance: null, ms: Date.now() - t0, error: err.message });
      }
    }
  };
  const workers = Array.from({ length: 10 }, worker);
  await sleep(1500);
  const beforeStop = live.length;
  // Async on purpose: execSync would block the event loop and pause the load workers
  // for the whole shutdown, hiding exactly the window this check is about.
  const stopStarted = Date.now();
  await new Promise((resolve, reject) => exec(`${COMPOSE} stop api1`, (err) => (err ? reject(err) : resolve())));
  const stopDurationMs = Date.now() - stopStarted;
  await sleep(8000);
  stopLoad = true;
  await Promise.all(workers);
  const afterStopReqs = live.slice(beforeStop);
  const failed = afterStopReqs.filter((r) => r.status !== 200);
  record('Failover under concurrent load: requests during/after stopping api1', failed.length === 0, {
    totalRequests: live.length,
    requestsAfterStopCommand: afterStopReqs.length,
    statuses: tally(afterStopReqs.map((r) => r.status)),
    servedBy: tally(afterStopReqs.map((r) => r.instance)),
    nonSuccess: failed.length,
    maxLatencyMs: Math.max(...afterStopReqs.map((r) => r.ms)),
    stopCommandDurationMs: stopDurationMs,
  });

  // 4b. Steady state with api1 down: everything should be served by api2.
  const during = [];
  for (let i = 0; i < 20; i += 1) during.push(await call('/api/health'));
  const failoverOk = during.every((r) => r.status === 200 && r.instance === 'api2');
  const aiStatus = await call('/api/ai/status');
  record('With api1 stopped, all requests succeed via api2', failoverOk && aiStatus.status === 200, {
    statuses: tally(during.map((r) => r.status)),
    servedBy: tally(during.map((r) => r.instance)),
  });

  execSync(`${COMPOSE} start api1`, { stdio: 'ignore' });
  const back = await waitHealthy('api1');
  const inRotation = await waitInRotation();
  const after = [];
  for (let i = 0; i < 20; i += 1) after.push((await call('/api/health')).instance);
  record('After restarting api1, traffic is balanced across both again', back && inRotation && Boolean(tally(after).api1 && tally(after).api2), { distribution: tally(after) });

  results.finishedAt = new Date().toISOString();
  results.passed = results.checks.every((c) => c.pass);
  const out = path.join(__dirname, '..', 'load-tests', 'results', 'lb-results.json');
  fs.writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`\n${results.passed ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED'} — results written to ${path.relative(process.cwd(), out)}`);
  process.exit(results.passed ? 0 : 1);
}

main().catch((err) => {
  console.error('LB test crashed:', err.message);
  process.exit(1);
});
