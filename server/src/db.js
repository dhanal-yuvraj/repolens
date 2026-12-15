'use strict';

const mongoose = require('mongoose');

// Wrap any `$`-prefixed keys in query filters with $eq (defence against NoSQL operator injection).
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);
// Fail fast (and map to 503) instead of queueing queries for 10s while disconnected.
mongoose.set('bufferTimeoutMS', 3000);

async function connectDatabase(uri, logger) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error('MongoDB error', { error: err.message }));

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 20,
  });
  // Ensure indexes (unique constraints, TTL) exist before serving traffic.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  return mongoose.connection;
}

async function disconnectDatabase() {
  await mongoose.disconnect();
}

module.exports = { connectDatabase, disconnectDatabase };
