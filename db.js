const { createClient } = require('@libsql/client');

const db = createClient({
  url: process.env.DATABASE_URL || 'file:local.db',
  authToken: process.env.DATABASE_AUTH_TOKEN,
});

async function init() {
  await db.batch([
    `CREATE TABLE IF NOT EXISTS users (
       id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sessions (
       token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS lists (
       id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS items (
       id INTEGER PRIMARY KEY, list_id INTEGER NOT NULL, text TEXT NOT NULL,
       done INTEGER NOT NULL DEFAULT 0)`,
  ], 'write');
}

const run = (sql, args = []) => db.execute({ sql, args });
module.exports = { db, init, run };
