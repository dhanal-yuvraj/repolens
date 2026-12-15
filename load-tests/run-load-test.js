'use strict';

/**
 * Controlled load test with autocannon. Never point this at real GitHub/Gemini:
 * run the API (or the Docker stack) against the mock upstream first.
 *
 *   LOAD_BASE_URL=http://localhost:8080 node load-tests/run-load-test.js
 *
 * Env: LOAD_BASE_URL, LOAD_DURATION_SEC (default 10), LOAD_CONNECTIONS (default "10,25,50"),
 *      LOAD_SCENARIOS (default "health,analysis-cached"), LOAD_LABEL (results file suffix)
 */
const autocannon = require('autocannon');
const fs = require('node:fs');
const path = require('node:path');

const BASE = (process.env.LOAD_BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const DURATION = Number(process.env.LOAD_DURATION_SEC || 10);
const CONNECTIONS = (process.env.LOAD_CONNECTIONS || '10,25,50').split(',').map(Number);
const LABEL = process.env.LOAD_LABEL || 'run';

const SCENARIOS = {
  health: { path: '/api/health', note: 'Liveness endpoint (no DB, no rate limit)' },
  'analysis-cached': { path: '/api/repos/loadtest/sample', note: 'Full analysis served from the MongoDB cache, through rate limiters' },
  'ai-status': { path: '/api/ai/status', note: 'Light API route through the general rate limiter' },
};
const selected = (process.env.LOAD_SCENARIOS || 'health,analysis-cached').split(',');

function run(url, connections) {
  return new Promise((resolve, reject) => {
    autocannon({ url, connections, duration: DURATION, timeout: 10 }, (err, res) => (err ? reject(err) : resolve(res)));
  });
}

async function main() {
  // Warm the cache so the analysis scenario measures cached reads.
  await fetch(`${BASE}${SCENARIOS['analysis-cached'].path}`).catch(() => {});

  const rows = [];
  for (const name of selected) {
    const scenario = SCENARIOS[name];
    if (!scenario) throw new Error(`Unknown scenario ${name}`);
    for (const c of CONNECTIONS) {
      process.stdout.write(`Running ${name} @ ${c} connections for ${DURATION}s... `);
      const r = await run(`${BASE}${scenario.path}`, c);
      const total = r.requests.total;
      const non2xx = r.non2xx || 0;
      const row = {
        scenario: name,
        connections: c,
        durationSec: DURATION,
        requests: total,
        rpsAvg: Math.round(r.requests.average),
        latencyAvgMs: r.latency.average,
        latencyP50Ms: r.latency.p50,
        latencyP90Ms: r.latency.p90,
        latencyP97_5Ms: r.latency.p97_5,
        latencyP99Ms: r.latency.p99,
        latencyMaxMs: r.latency.max,
        errors: r.errors,
        timeouts: r.timeouts,
        non2xx,
        errorRatePct: total ? Math.round(((non2xx + r.errors) / total) * 10000) / 100 : 0,
        statusCodes: r.statusCodeStats ? Object.fromEntries(Object.entries(r.statusCodeStats).map(([k, v]) => [k, v.count])) : {},
      };
      rows.push(row);
      console.log(`${row.rpsAvg} req/s, avg ${row.latencyAvgMs} ms, p99 ${row.latencyP99Ms} ms, statuses ${JSON.stringify(row.statusCodes)}`);
    }
  }

  const out = { base: BASE, date: new Date().toISOString(), node: process.version, scenarios: Object.fromEntries(selected.map((s) => [s, SCENARIOS[s].note])), results: rows };
  const file = path.join(__dirname, 'results', `load-${LABEL}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nResults written to ${path.relative(process.cwd(), file)}`);
}

main().catch((err) => {
  console.error('Load test failed:', err.message);
  process.exit(1);
});
