import path from 'node:path';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';
import { seed } from './seed.ts';

const production = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET ?? (production ? undefined : 'development-only-secret');
if (!sessionSecret) throw new Error('Set SESSION_SECRET to a long random value.');

const db = openDatabase(process.env.DATABASE_PATH ?? 'data/foolscap.db');
seed(db);

const port = Number(process.env.PORT ?? 3000);
const server = createApp({
  db,
  sessionSecret,
  // Cookies need HTTPS in production. Set COOKIE_SECURE=false to try the image over plain HTTP.
  secureCookies: production && process.env.COOKIE_SECURE !== 'false',
  webRoot: path.resolve(import.meta.dirname, '../dist'),
}).listen(port, () => console.log(`Foolscap API on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
