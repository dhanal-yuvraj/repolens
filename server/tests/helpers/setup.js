'use strict';

const mongoose = require('mongoose');
const path = require('node:path');
const os = require('node:os');
const { loadConfig } = require('../../src/config');
require('../../src/db'); // applies global mongoose settings (sanitizeFilter, strictQuery)

const BASE_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017';

function testConfig(overrides = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    CORS_ORIGINS: 'http://localhost:5173',
    GITHUB_MAX_RETRIES: '1',
    ...overrides,
  });
}

/** Connect to an isolated database for the calling test file. */
async function connectTestDb(testFile) {
  const name = `repolens_test_${path.basename(testFile).replace(/\W+/g, '_')}_${process.pid}`.slice(0, 60);
  await mongoose.connect(`${BASE_URI.replace(/\/$/, '')}/${name}`, {
    serverSelectionTimeoutMS: 5000,
    // The MongoDB 7 driver loads `os` via dynamic import(), which Jest's CommonJS
    // sandbox does not support; supplying the adapter explicitly avoids it.
    runtimeAdapters: { os },
  });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  return mongoose.connection;
}

async function resetDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

async function dropTestDb() {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

module.exports = { testConfig, connectTestDb, resetDb, dropTestDb };
