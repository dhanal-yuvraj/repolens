'use strict';

const mongoose = require('mongoose');

function createHealthController({ config, state }) {
  const instance = () => (config.exposeInstanceId ? { instance: config.instanceId } : {});

  /** Liveness: the process is up and serving HTTP. No dependency checks. */
  function health(req, res) {
    res.json({ success: true, data: { status: 'ok', uptimeSec: Math.round(process.uptime()), ...instance() }, message: 'OK' });
  }

  /** Readiness: MongoDB reachable and the instance is not shutting down. */
  async function ready(req, res) {
    const checks = { database: 'down', shuttingDown: state.shuttingDown };
    let ok = false;
    if (!state.shuttingDown && mongoose.connection.readyState === 1) {
      try {
        await mongoose.connection.db.admin().command({ ping: 1 });
        checks.database = 'up';
        ok = true;
      } catch {
        checks.database = 'down';
      }
    }
    checks.github = { tokenConfigured: Boolean(config.github.token) };
    checks.ai = { configured: Boolean(config.gemini.apiKey) };
    res.status(ok ? 200 : 503).json({
      success: ok,
      data: { status: ok ? 'ready' : 'not_ready', checks, ...instance() },
      message: ok ? 'Ready' : 'Not ready',
      ...(ok ? {} : { code: 'NOT_READY' }),
    });
  }

  return { health, ready };
}

module.exports = { createHealthController };
