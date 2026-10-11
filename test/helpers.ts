import { PGlite } from '@electric-sql/pglite';
import { hashPassword, type ScryptParams } from '../src/auth/password.js';
import { createApp } from '../src/create-app.js';
import type { Db } from '../src/db/db.js';
import { runMigrations } from '../src/db/migrations.js';
import { createPgliteDb, pgliteExecutor } from '../src/db/pglite.js';
import type { Complete } from '../src/lookup/groq.js';

export const ORIGIN = 'https://app.example.com';
export const FOREIGN_ORIGIN = 'https://evil.example.com';

export const TEST_PASSWORDS = {
  owner: 'owner-test-passphrase',
  other: 'other-test-passphrase',
  wrong: 'wrong-test-passphrase',
} as const;

export const FAST_SCRYPT_PARAMS: ScryptParams = { N: 2 ** 10, r: 8, p: 1 };

const START_TIME = Date.UTC(2026, 9, 9, 12, 0, 0);

export interface TestClock {
  now: () => number;
  advance: (ms: number) => void;
}

export type TestApp = ReturnType<typeof createApp>;

export interface TestContext {
  pg: PGlite;
  db: Db;
  app: TestApp;
  clock: TestClock;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

export async function setupTest(options: { complete?: Complete } = {}): Promise<TestContext> {
  const pg = new PGlite();
  await runMigrations(pgliteExecutor(pg));
  const db = createPgliteDb(pg);
  const clock = createClock(START_TIME);
  const app = createApp({
    db,
    config: { frontendOrigins: [ORIGIN] },
    now: clock.now,
    complete: options.complete ?? null,
  });
  return {
    pg,
    db,
    app,
    clock,
    reset: async () => {
      await pg.exec(
        'truncate users, sessions, records, lookups, lookup_usage cascade; update login_lockout set failed_logins = 0, locked_until = null',
      );
    },
    close: () => pg.close(),
  };
}

function createClock(start: number): TestClock {
  let time = start;
  return {
    now: () => time,
    advance: (ms) => {
      time += ms;
    },
  };
}

export async function createUser(db: Db, username: string, password: string): Promise<string> {
  const [row] = await db.query<{ id: string }>(
    'insert into users (username, password_hash) values ($1, $2) returning id',
    [username, await hashPassword(password, FAST_SCRYPT_PARAMS)],
  );
  if (!row) throw new Error('user not created');
  return row.id;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
  origin?: string;
  headers?: Record<string, string>;
}

export function request(ctx: TestContext, path: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.origin) headers.Origin = options.origin;
  return ctx.app.request(path, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

export function postRaw(app: TestApp, path: string, body: string) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

export async function login(ctx: TestContext, username: string, password: string) {
  const res = await request(ctx, '/api/auth/login', { body: { username, password } });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return (await res.json()) as { token: string; username: string; expiresAt: number };
}
