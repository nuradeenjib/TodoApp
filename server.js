const app = require('./app');
const { init } = require('./db');

if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required in production.');
  process.exit(1);
}
const port = process.env.PORT || 3000;
init().then(() => app.listen(port, () => console.log(`http://localhost:${port}`)));
