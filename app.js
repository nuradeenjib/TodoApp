const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { db, run } = require('./db');

const PROD = process.env.NODE_ENV === 'production';
const WEEK = 7 * 24 * 60 * 60 * 1000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

function text(value, label, max) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) throw fail(400, `${label} cannot be empty.`);
  if (s.length > max) throw fail(400, `${label} must be ${max} characters or fewer.`);
  return s;
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: { directives: { upgradeInsecureRequests: PROD ? [] : null } },
}));
app.use((req, res, next) => {
  if (PROD && !req.secure) return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  next();
});
app.use(express.json({ limit: '10kb' }));

// CSRF defence: state-changing requests must carry a header other sites cannot add.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'todo') {
    return res.status(403).json({ error: 'Request blocked.' });
  }
  next();
});

const readToken = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
const cookieOpts = { httpOnly: true, sameSite: 'lax', secure: PROD, path: '/' };

app.use(async (req, res, next) => {
  const token = readToken(req);
  if (token) {
    const r = await run(
      `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`, [sha(token), Date.now()]);
    req.user = r.rows[0];
  }
  next();
});

async function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]);
  await run('INSERT INTO sessions VALUES (?, ?, ?)', [sha(token), userId, Date.now() + WEEK]);
  res.cookie('sid', token, { ...cookieOpts, maxAge: WEEK });
}

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 50,
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});

app.post('/api/signup', authLimit, async (req, res) => {
  const email = text(req.body?.email, 'Email', 254).toLowerCase();
  const password = req.body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Enter a valid email address.');
  if (typeof password !== 'string' || !password) throw fail(400, 'Password cannot be empty.');
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    throw fail(400, 'Password must be 8 to 72 characters.');
  }
  const r = await run(
    'INSERT INTO users (email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO NOTHING RETURNING id',
    [email, await bcrypt.hash(password, 12)]);
  if (!r.rows.length) throw fail(409, 'An account with that email already exists.');
  await startSession(res, r.rows[0].id);
  res.status(201).json({ email });
});

app.post('/api/login', authLimit, async (req, res) => {
  const email = text(req.body?.email, 'Email', 254).toLowerCase();
  const password = req.body?.password;
  if (typeof password !== 'string' || !password) throw fail(400, 'Password cannot be empty.');
  const user = (await run('SELECT * FROM users WHERE email = ?', [email])).rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw fail(401, 'Wrong email or password.');
  await startSession(res, user.id);
  res.json({ email });
});

app.post('/api/logout', async (req, res) => {
  const token = readToken(req);
  if (token) await run('DELETE FROM sessions WHERE token_hash = ?', [sha(token)]);
  res.clearCookie('sid', cookieOpts).status(204).end();
});

// Everything below requires a session. Every query is scoped to req.user.id.
const api = express.Router();
api.use((req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please log in.' })));

const OWN_LIST = 'list_id IN (SELECT id FROM lists WHERE user_id = ?)';
const found = (r) => { if (!r.rows.length) throw fail(404, 'Not found.'); return r.rows[0]; };
const toItem = (i) => ({ id: i.id, text: i.text, done: !!i.done });
const ownList = async (req) =>
  found(await run('SELECT id, name FROM lists WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]));

api.get('/me', (req, res) => res.json({ email: req.user.email }));

api.get('/lists', async (req, res) => {
  const r = await run(
    `SELECT l.id, l.name, COUNT(i.id) AS open FROM lists l
     LEFT JOIN items i ON i.list_id = l.id AND i.done = 0
     WHERE l.user_id = ? GROUP BY l.id ORDER BY l.id`, [req.user.id]);
  res.json(r.rows);
});

api.post('/lists', async (req, res) => {
  const name = text(req.body?.name, 'List name', 100);
  const r = await run('INSERT INTO lists (user_id, name) VALUES (?, ?) RETURNING id, name',
    [req.user.id, name]);
  res.status(201).json({ ...r.rows[0], open: 0 });
});

api.patch('/lists/:id', async (req, res) => {
  const name = text(req.body?.name, 'List name', 100);
  res.json(found(await run('UPDATE lists SET name = ? WHERE id = ? AND user_id = ? RETURNING id, name',
    [name, req.params.id, req.user.id])));
});

api.delete('/lists/:id', async (req, res) => {
  const list = await ownList(req);
  await db.batch([
    { sql: 'DELETE FROM items WHERE list_id = ?', args: [list.id] },
    { sql: 'DELETE FROM lists WHERE id = ?', args: [list.id] },
  ], 'write');
  res.status(204).end();
});

api.get('/lists/:id/items', async (req, res) => {
  const list = await ownList(req);
  const r = await run('SELECT * FROM items WHERE list_id = ? ORDER BY done, id', [list.id]);
  res.json(r.rows.map(toItem));
});

api.post('/lists/:id/items', async (req, res) => {
  const list = await ownList(req);
  const value = text(req.body?.text, 'Item', 500);
  const r = await run('INSERT INTO items (list_id, text) VALUES (?, ?) RETURNING *', [list.id, value]);
  res.status(201).json(toItem(r.rows[0]));
});

api.delete('/lists/:id/completed', async (req, res) => {
  const list = await ownList(req);
  await run('DELETE FROM items WHERE list_id = ? AND done = 1', [list.id]);
  res.status(204).end();
});

api.patch('/items/:id', async (req, res) => {
  const { text: t, done } = req.body || {};
  const value = t === undefined ? null : text(t, 'Item', 500);
  if (done !== undefined && typeof done !== 'boolean') throw fail(400, 'Invalid value.');
  const r = await run(
    `UPDATE items SET text = COALESCE(?, text), done = COALESCE(?, done)
     WHERE id = ? AND ${OWN_LIST} RETURNING *`,
    [value, done === undefined ? null : Number(done), req.params.id, req.user.id]);
  res.json(toItem(found(r)));
});

api.delete('/items/:id', async (req, res) => {
  found(await run(`DELETE FROM items WHERE id = ? AND ${OWN_LIST} RETURNING id`,
    [req.params.id, req.user.id]));
  res.status(204).end();
});

app.use('/api', api);

const view = (name) => path.join(__dirname, 'views', name);
app.get('/', (req, res) => (req.user ? res.sendFile(view('app.html')) : res.redirect('/login')));
app.get('/login', (req, res) => (req.user ? res.redirect('/') : res.sendFile(view('login.html'))));
app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  if (!err.expose) console.error(err);
  res.status(err.status || 500)
    .json({ error: err.expose ? err.message : 'Something went wrong. Please try again.' });
});

module.exports = app;
