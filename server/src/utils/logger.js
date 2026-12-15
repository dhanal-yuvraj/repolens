'use strict';

/**
 * Minimal structured (JSON-lines) logger. Keeps dependencies small and makes
 * logs easy to ship from containers. Never pass secrets in `fields`.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function createLogger({ level = 'info', base = {} } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  function write(lvl, msg, fields) {
    if (LEVELS[lvl] < threshold) return;
    const entry = { time: new Date().toISOString(), level: lvl, msg, ...base, ...fields };
    const line = JSON.stringify(entry);
    if (lvl === 'error' || lvl === 'warn') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  }

  return {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    child: (extra) => createLogger({ level, base: { ...base, ...extra } }),
  };
}

/** Convert an error to a log-safe object (no request objects, headers, or tokens). */
function serializeError(err) {
  if (!err) return undefined;
  return { name: err.name, message: err.message, code: err.code, stack: err.stack };
}

module.exports = { createLogger, serializeError };
