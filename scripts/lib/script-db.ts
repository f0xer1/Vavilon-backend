import { Pool } from '@neondatabase/serverless';
import { loadDotEnvIfPresent } from '../../src/config.js';
import type { SqlExecutor } from '../../src/db/db.js';
import { LOCAL_DATA_DIR, openLocalPglite, pgliteExecutor } from '../../src/db/pglite.js';

export interface ScriptDb extends SqlExecutor {
  label: string;
  close(): Promise<void>;
}

export async function openScriptDb(): Promise<ScriptDb> {
  loadDotEnvIfPresent();
  const databaseUrl = process.env.DATABASE_URL;
  return databaseUrl ? openNeon(databaseUrl) : openLocal();
}

async function openNeon(databaseUrl: string): Promise<ScriptDb> {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  return {
    label: `Neon (${new URL(databaseUrl).host})`,
    async exec(sql) {
      await client.query(sql);
    },
    async query(text, params = []) {
      return (await client.query(text, params)).rows;
    },
    async close() {
      client.release();
      await pool.end();
    },
  };
}

function openLocal(): ScriptDb {
  const pg = openLocalPglite();
  return {
    label: `PGlite (${LOCAL_DATA_DIR}) — dev-сервер має бути зупинений`,
    ...pgliteExecutor(pg),
    async close() {
      await pg.close();
    },
  };
}
