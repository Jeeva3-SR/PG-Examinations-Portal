/**
 * An in-memory PostgreSQL (pg-mem) loaded with the timetable module's tables (schema.sql) and
 * sample data (sample.sql). Used by `npm run serve:memory` so the real PostgreSQL code path of
 * item 5 runs without a PostgreSQL server. Returns a pg-compatible Pool.
 */
const fs = require('fs');
const path = require('path');

function createDemoDb({ withSample = true } = {}) {
  const { newDb } = require('pg-mem');
  const db = newDb();
  db.public.none(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  if (withSample) db.public.none(fs.readFileSync(path.join(__dirname, 'sample.sql'), 'utf8'));
  return db;
}

function createDemoPool(options) {
  const db = createDemoDb(options);
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

module.exports = { createDemoDb, createDemoPool };
