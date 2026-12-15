'use strict';

const mongoose = require('mongoose');
const os = require('node:os');

/** Start every E2E run from an empty database. */
module.exports = async function globalSetup() {
  const uri = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/repolens_e2e';
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000, runtimeAdapters: { os } }).asPromise();
  await conn.dropDatabase();
  await conn.close();
};
