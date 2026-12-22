const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'test.db')}`;
const app = require('../app');
const { init } = require('../db');

let base, server;
test.before(async () => {
  await init();
  await new Promise((ok) => { server = app.listen(0, ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, url, body, headers = { 'X-Requested-With': 'todo' }) => {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', cookie, ...headers },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const raw = await res.text();
    return { status: res.status, headers: res.headers, data: raw.startsWith('{') || raw.startsWith('[') ? JSON.parse(raw) : raw };
  };
}
const creds = (email) => ({ email, password: 'correct-horse' });

test('signed-out visitors are blocked', async () => {
  const c = client();
  assert.equal((await c('GET', '/')).headers.get('location'), '/login');
  assert.equal((await c('GET', '/api/lists')).status, 401);
  assert.equal((await c('GET', '/app.html')).status, 404);
});

test('sign-up, errors, log out, log in', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/signup', { email: '', password: '' })).status, 400);
  assert.equal((await c('POST', '/api/signup', creds('a@x.com'))).status, 201);
  assert.equal((await c('POST', '/api/signup', creds('A@x.com'))).status, 409);
  await c('POST', '/api/logout');
  assert.equal((await c('GET', '/api/lists')).status, 401);
  assert.equal((await c('POST', '/api/login', { email: 'a@x.com', password: 'nope-nope' })).status, 401);
  assert.equal((await c('POST', '/api/login', creds('a@x.com'))).status, 200);
});

test('lists, items and isolation between users', async () => {
  const a = client(), b = client();
  await a('POST', '/api/login', creds('a@x.com'));
  await b('POST', '/api/signup', creds('b@x.com'));

  const list = (await a('POST', '/api/lists', { name: 'Shopping' })).data;
  const item = (await a('POST', `/api/lists/${list.id}/items`, { text: 'Milk' })).data;
  assert.equal((await a('GET', '/api/lists')).data[0].open, 1);
  assert.equal((await a('PATCH', `/api/items/${item.id}`, { done: true })).data.done, true);
  assert.equal((await a('GET', '/api/lists')).data[0].open, 0);
  assert.equal((await a('PATCH', `/api/items/${item.id}`, { done: false, text: 'Oat milk' })).data.text, 'Oat milk');

  assert.deepEqual((await b('GET', '/api/lists')).data, []);
  for (const [m, u, body] of [
    ['GET', `/api/lists/${list.id}/items`], ['POST', `/api/lists/${list.id}/items`, { text: 'x' }],
    ['PATCH', `/api/lists/${list.id}`, { name: 'x' }], ['DELETE', `/api/lists/${list.id}`],
    ['DELETE', `/api/lists/${list.id}/completed`],
    ['PATCH', `/api/items/${item.id}`, { done: true }], ['DELETE', `/api/items/${item.id}`],
  ]) assert.equal((await b(m, u, body)).status, 404, `${m} ${u}`);

  assert.equal((await a('PATCH', `/api/lists/${list.id}`, { name: 'Food' })).data.name, 'Food');
  assert.equal((await a('DELETE', `/api/items/${item.id}`)).status, 204);
  assert.equal((await a('DELETE', `/api/lists/${list.id}`)).status, 204);
});

test('requests without the CSRF header are rejected', async () => {
  assert.equal((await client()('POST', '/api/login', creds('a@x.com'), {})).status, 403);
});
