import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_PULL, type SyncRecord, type SyncResponse } from '../src/sync/schema.js';
import { keepLatestVersions } from '../src/sync/store.js';
import {
  createUser,
  login,
  request,
  setupTest,
  TEST_PASSWORDS,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let token: string;
let otherToken: string;

beforeAll(async () => {
  ctx = await setupTest();
});
beforeEach(async () => {
  await ctx.reset();
  await createUser(ctx.db, 'me', TEST_PASSWORDS.owner);
  await createUser(ctx.db, 'other', TEST_PASSWORDS.other);
  token = (await login(ctx, 'me', TEST_PASSWORDS.owner)).token;
  otherToken = (await login(ctx, 'other', TEST_PASSWORDS.other)).token;
});
afterAll(() => ctx.close());

function record(id: string, updatedAt: number, data: Record<string, unknown> = {}): SyncRecord {
  return { collection: 'items', id, updatedAt, deletedAt: null, data };
}

function sync(body: unknown, auth = token) {
  return request(ctx, '/api/sync', { body, token: auth });
}

async function syncOk(cursor: string | null, changes: SyncRecord[] = [], auth = token) {
  const res = await sync({ cursor, changes }, auth);
  expect(res.status).toBe(200);
  return (await res.json()) as SyncResponse;
}

describe('sync', () => {
  it('requires a token', async () => {
    expect((await sync({ cursor: null, changes: [] }, '')).status).toBe(401);
  });

  it('push, then pull from scratch returns the same records', async () => {
    const changes: SyncRecord[] = [
      record('a', 1000, { front: 'żółw', back: 'turtle' }),
      { collection: 'settings', id: 'settings', updatedAt: 2000, deletedAt: null, data: { x: 1 } },
    ];
    const first = await syncOk(null, changes);
    expect(first.changes).toEqual(changes);
    expect(first.hasMore).toBe(false);
    expect(first.cursor).toMatch(/^\d+$/);

    const again = await syncOk(null);
    expect(again.changes).toEqual(changes);
  });

  it('nothing new → empty and the same cursor', async () => {
    const { cursor } = await syncOk(null, [record('a', 1)]);
    expect(await syncOk(cursor)).toEqual({ cursor, changes: [], hasMore: false });
    expect(await syncOk(null, [], otherToken)).toEqual({
      cursor: null,
      changes: [],
      hasMore: false,
    });
  });

  it('newer updatedAt wins; older and equal are ignored', async () => {
    const { cursor } = await syncOk(null, [record('a', 2000, { v: 'new' })]);

    const older = await syncOk(cursor, [record('a', 1000, { v: 'old' })]);
    expect(older.changes).toEqual([]);
    const equal = await syncOk(cursor, [record('a', 2000, { v: 'same-time' })]);
    expect(equal.changes).toEqual([]);

    const newer = await syncOk(cursor, [record('a', 3000, { v: 'newest' })]);
    expect(newer.changes).toEqual([record('a', 3000, { v: 'newest' })]);
    expect(BigInt(newer.cursor ?? 0)).toBeGreaterThan(BigInt(cursor ?? 0));
  });

  it('duplicates in one batch: the newest is stored', async () => {
    const res = await syncOk(null, [
      record('a', 1, { v: 1 }),
      record('a', 3, { v: 3 }),
      record('a', 2, { v: 2 }),
    ]);
    expect(res.changes).toEqual([record('a', 3, { v: 3 })]);
    expect(keepLatestVersions([record('x', 5), record('x', 5, { second: true })])).toEqual([
      record('x', 5),
    ]);
  });

  it('the same id in different collections means different records', async () => {
    const res = await syncOk(null, [
      { collection: 'blocks', id: 'same', updatedAt: 1, deletedAt: null, data: { b: 1 } },
      { collection: 'courses', id: 'same', updatedAt: 1, deletedAt: null, data: { c: 1 } },
    ]);
    expect(res.changes).toHaveLength(2);
  });

  it('deletedAt is stored and returned', async () => {
    const { cursor } = await syncOk(null, [record('a', 1000, { front: 'x' })]);
    const deleted = { ...record('a', 2000, { front: 'x' }), deletedAt: 2000 };
    const res = await syncOk(cursor, [deleted]);
    expect(res.changes).toEqual([deleted]);
  });

  it('pagination: another device pulls everything from scratch without gaps', async () => {
    const total = MAX_PULL + 250;
    const all = Array.from({ length: total }, (_, i) => record(`r${i}`, i + 1));
    for (let i = 0; i < total; i += 500) await syncOk(null, all.slice(i, i + 500), otherToken);

    const page1 = await syncOk(null, [], otherToken);
    expect(page1.changes).toHaveLength(MAX_PULL);
    expect(page1.hasMore).toBe(true);
    const page2 = await syncOk(page1.cursor, [], otherToken);
    expect(page2.changes).toHaveLength(250);
    expect(page2.hasMore).toBe(false);
    const ids = new Set([...page1.changes, ...page2.changes].map((r) => r.id));
    expect(ids.size).toBe(total);
  });

  it('users can neither see nor overwrite records of other users', async () => {
    await syncOk(null, [record('mine', 1, { secret: true })]);
    expect((await syncOk(null, [], otherToken)).changes).toEqual([]);

    await syncOk(null, [record('mine', 99, { hacked: true })], otherToken);
    expect((await syncOk(null)).changes).toEqual([record('mine', 1, { secret: true })]);
  });

  it('validation: malformed requests → 400', async () => {
    const bad: unknown[] = [
      {},
      { cursor: null },
      { cursor: 'abc', changes: [] },
      { cursor: null, changes: [], extra: true },
      { cursor: null, changes: [{ ...record('a', 1), collection: 'users' }] },
      { cursor: null, changes: [{ ...record('a', 1), id: '' }] },
      { cursor: null, changes: [{ ...record('a', 1), id: 'x'.repeat(65) }] },
      { cursor: null, changes: [{ ...record('a', 1), updatedAt: 1.5 }] },
      { cursor: null, changes: [{ ...record('a', 1), updatedAt: -1 }] },
      { cursor: null, changes: [{ ...record('a', 1), data: [] }] },
      { cursor: null, changes: [{ ...record('a', 1), dirty: 1 }] },
      { cursor: null, changes: [record('a', 1, { big: 'x'.repeat(100 * 1024) })] },
      { cursor: null, changes: Array.from({ length: 501 }, (_, i) => record(`r${i}`, 1)) },
    ];
    for (const body of bad) {
      const res = await sync(body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_request' });
    }
  });
});
