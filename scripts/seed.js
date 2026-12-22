// Creates the judges' test account. Usage: SEED_PASSWORD=... npm run seed
const bcrypt = require('bcryptjs');
const { init, run } = require('../db');

(async () => {
  const email = (process.env.SEED_EMAIL || 'judge@example.com').toLowerCase();
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters).');
  await init();
  const user = await run(
    'INSERT INTO users (email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO NOTHING RETURNING id',
    [email, await bcrypt.hash(password, 12)]);
  if (!user.rows.length) return console.log('Account already exists; nothing changed.');
  const list = await run('INSERT INTO lists (user_id, name) VALUES (?, ?) RETURNING id',
    [user.rows[0].id, 'Launch checklist']);
  for (const [text, done] of [['Deploy the app', 1], ['Write the README', 1], ['Record the demo', 0], ['Submit links', 0]]) {
    await run('INSERT INTO items (list_id, text, done) VALUES (?, ?, ?)', [list.rows[0].id, text, done]);
  }
  console.log(`Created ${email}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
