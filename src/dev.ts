import { serve } from '@hono/node-server';
import { loadDotEnvIfPresent, parseOrigins } from './config.js';
import { createApp } from './create-app.js';
import type { Db } from './db/db.js';
import { runMigrations } from './db/migrations.js';
import { createNeonDb } from './db/neon.js';
import { createPgliteDb, LOCAL_DATA_DIR, openLocalPglite, pgliteExecutor } from './db/pglite.js';
import { groqCompleter } from './lookup/groq.js';

loadDotEnvIfPresent();

const port = Number(process.env.PORT ?? 8787);
const frontendOrigins = parseOrigins(process.env.FRONTEND_ORIGINS ?? 'http://localhost:5173');
const groqApiKey = process.env.GROQ_API_KEY?.trim();
const app = createApp({
  db: await openDevDb(),
  config: { frontendOrigins },
  complete: groqApiKey ? groqCompleter(groqApiKey) : null,
});
if (!groqApiKey) console.log('Word lookup is off: GROQ_API_KEY is not set.');

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API: http://localhost:${info.port}  (CORS: ${frontendOrigins.join(', ')})`);
});

async function openDevDb(): Promise<Db> {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    console.log('Database: Neon (DATABASE_URL). Run migrations with `npm run migrate`.');
    return createNeonDb(databaseUrl);
  }

  const pg = openLocalPglite();
  const applied = await runMigrations(pgliteExecutor(pg));
  if (applied.length > 0) console.log(`Applied migrations: ${applied.join(', ')}`);
  const db = createPgliteDb(pg);
  await warnIfNoUsers(db);
  console.log(`Database: PGlite (${LOCAL_DATA_DIR}).`);
  return db;
}

async function warnIfNoUsers(db: Db): Promise<void> {
  const [row] = await db.query<{ count: number }>('select count(*)::int as count from users');
  if (row?.count === 0) {
    console.log('No users yet: stop the server and run `npm run user:create`.');
  }
}
