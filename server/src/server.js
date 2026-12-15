'use strict';

const { loadConfig } = require('./config');
const { createLogger, serializeError } = require('./utils/logger');
const { connectDatabase, disconnectDatabase } = require('./db');

async function main() {
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel, base: { instance: config.instanceId } });

  if (config.jwt.usingFallbackSecret) logger.warn('JWT_SECRET is not set; using a random per-process secret (sessions reset on restart)');
  if (config.github.usingCustomBaseUrl) logger.warn('GITHUB_API_BASE_URL overrides the GitHub API origin (testing only)', { url: config.github.apiBaseUrl });
  if (!config.github.token) logger.info('GITHUB_TOKEN not set; using unauthenticated GitHub API (60 requests/hour)');
  if (!config.gemini.apiKey) logger.info('GEMINI_API_KEY not set; AI features disabled');

  const state = { shuttingDown: false };

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { error: serializeError(reason instanceof Error ? reason : new Error(String(reason))) });
  });

  await connectDatabase(config.mongoUri, logger);
  logger.info('Connected to MongoDB');

  // Required after the DB connection so rate limiters bind to the shared client.
  const { createApp } = require('./app');
  const app = createApp({ config, logger, state });

  const server = app.listen(config.port, () => logger.info('API listening', { port: config.port }));
  server.requestTimeout = 60000;
  server.headersTimeout = 20000;
  server.keepAliveTimeout = 65000; // longer than NGINX upstream keepalive_timeout

  let closing = false;
  async function shutdown(signal, exitCode = 0) {
    if (closing) return;
    closing = true;
    state.shuttingDown = true; // /api/ready starts returning 503
    // Drain delay only for orderly stops (SIGTERM/SIGINT), never after a crash.
    const drainMs = exitCode === 0 ? config.shutdownDrainMs : 0;
    logger.info('Shutting down', { signal, drainMs });
    const force = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, config.shutdownTimeoutMs + drainMs);
    force.unref();
    // Stop accepting connections immediately: new connections are refused at once,
    // so a load balancer fails over to another instance without waiting for a timeout.
    // In-flight requests finish normally.
    let drained = false;
    server.close(() => {
      drained = true;
    });
    server.closeIdleConnections();
    if (drainMs > 0) await new Promise((r) => setTimeout(r, drainMs));
    while (!drained) await new Promise((r) => setTimeout(r, 50));
    try {
      await disconnectDatabase();
    } finally {
      logger.info('Shutdown complete');
      process.exit(exitCode);
    }
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: serializeError(err) });
    shutdown('uncaughtException', 1);
  });
}

main().catch((err) => {
  process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'Startup failed', error: err.message })}\n`);
  process.exit(1);
});
