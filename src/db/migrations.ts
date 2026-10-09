import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inTransaction, type SqlExecutor } from './db.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

export async function runMigrations(executor: SqlExecutor): Promise<string[]> {
  await createMigrationsTable(executor);
  const applied = await appliedMigrations(executor);
  const pending = (await migrationFiles()).filter((name) => !applied.has(name));
  for (const name of pending) {
    await applyMigration(executor, name);
  }
  return pending;
}

async function createMigrationsTable(executor: SqlExecutor): Promise<void> {
  await executor.exec(
    'create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())',
  );
}

async function appliedMigrations(executor: SqlExecutor): Promise<Set<string>> {
  const rows = await executor.query<{ name: string }>('select name from _migrations');
  return new Set(rows.map((row) => row.name));
}

async function migrationFiles(): Promise<string[]> {
  const files = await readdir(MIGRATIONS_DIR);
  return files.filter((file) => file.endsWith('.sql')).sort();
}

async function applyMigration(executor: SqlExecutor, name: string): Promise<void> {
  const sql = await readFile(join(MIGRATIONS_DIR, name), 'utf8');
  await inTransaction(executor, async () => {
    await executor.exec(sql);
    await executor.query('insert into _migrations (name) values ($1)', [name]);
  });
}
