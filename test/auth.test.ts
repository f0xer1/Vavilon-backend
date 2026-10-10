import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_FAILED_LOGINS } from '../src/auth/lockout.js';
import { hashToken, SESSION_REFRESH_INTERVAL_MS, SESSION_TTL_MS } from '../src/auth/token.js';
import {
  createUser,
  login,
  postRaw,
  request,
  setupTest,
  TEST_PASSWORDS,
  type TestContext,
} from './helpers.js';

const USER = 'owner';
const PASSWORD = TEST_PASSWORDS.owner;
const WRONG_PASSWORD = TEST_PASSWORDS.wrong;
const MINUTE = 60_000;

let ctx: TestContext;
beforeAll(async () => {
  ctx = await setupTest();
});
beforeEach(async () => {
  await ctx.reset();
  await createUser(ctx.db, USER, PASSWORD);
});
afterAll(() => ctx.close());

const attempt = (password: string, username = USER) =>
  request(ctx, '/api/auth/login', { body: { username, password } });

async function failLogins(times: number, username = USER) {
  for (let i = 0; i < times; i++) await attempt(WRONG_PASSWORD, username);
}

async function storedLockout() {
  const [lockout] = await ctx.db.query<{ failed_logins: number; locked_until: number | null }>(
    'select failed_logins, locked_until::float8 as locked_until from login_lockout',
  );
  return lockout;
}

describe('login', () => {
  it('correct password → token, only its hash is stored', async () => {
    const res = await attempt(PASSWORD);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; username: string; expiresAt: number };
    expect(Object.keys(body).sort()).toEqual(['expiresAt', 'token', 'username']);
    expect(body.username).toBe(USER);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.expiresAt).toBe(ctx.clock.now() + SESSION_TTL_MS);

    const sessions = await ctx.db.query<{ token_hash: string }>('select token_hash from sessions');
    expect(sessions).toEqual([{ token_hash: hashToken(body.token) }]);
  });

  it('wrong password and unknown user → the same 401 response', async () => {
    const wrong = await attempt(WRONG_PASSWORD);
    const unknown = await attempt(PASSWORD, 'nobody');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: 'invalid_credentials' });
    expect(await unknown.json()).toEqual({ error: 'invalid_credentials' });
  });

  it('malformed body → 400', async () => {
    const missingPassword = await request(ctx, '/api/auth/login', { body: { username: USER } });
    expect(missingPassword.status).toBe(400);

    const extraField = await request(ctx, '/api/auth/login', {
      body: { username: USER, password: PASSWORD, extra: 1 },
    });
    expect(extraField.status).toBe(400);

    const notJson = await postRaw(ctx.app, '/api/auth/login', '{not json');
    expect(notJson.status).toBe(400);
    expect(await notJson.json()).toEqual({ error: 'bad_request' });
  });

  it('lockout duration: 1, 2, 4, 8, then 15 min', async () => {
    await failLogins(MAX_FAILED_LOGINS - 1);
    expect((await storedLockout())?.locked_until).toBeNull();

    for (const minutes of [1, 2, 4, 8, 15, 15]) {
      await failLogins(1);
      expect((await storedLockout())?.locked_until).toBe(ctx.clock.now() + minutes * MINUTE);
      ctx.clock.advance(minutes * MINUTE);
    }
  });

  it('after 5 failures login is locked even with the correct password, then unlocks', async () => {
    await failLogins(MAX_FAILED_LOGINS);

    expect((await attempt(PASSWORD)).status).toBe(401);
    ctx.clock.advance(MINUTE - 1);
    expect((await attempt(PASSWORD)).status).toBe(401);

    ctx.clock.advance(1);
    expect((await attempt(PASSWORD)).status).toBe(200);
    expect(await storedLockout()).toEqual({ failed_logins: 0, locked_until: null });
  });

  it('the sixth failure after unlocking locks for 2 minutes', async () => {
    await failLogins(MAX_FAILED_LOGINS);
    ctx.clock.advance(MINUTE);
    await failLogins(1);

    ctx.clock.advance(2 * MINUTE - 1);
    expect((await attempt(PASSWORD)).status).toBe(401);
    ctx.clock.advance(1);
    expect((await attempt(PASSWORD)).status).toBe(200);
  });

  it('attempts during a lockout are not counted', async () => {
    await failLogins(MAX_FAILED_LOGINS);
    await failLogins(3);
    expect((await storedLockout())?.failed_logins).toBe(MAX_FAILED_LOGINS);
  });

  it('failures with unknown usernames lock sign-in for every username', async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await failLogins(1, `nobody-${i}`);

    expect((await attempt(PASSWORD)).status).toBe(401);
    ctx.clock.advance(MINUTE);
    expect((await attempt(PASSWORD)).status).toBe(200);
  });

  it('parallel attempts cannot get past the limit', async () => {
    const burst = Array.from({ length: 20 }, () => attempt(WRONG_PASSWORD));
    const statuses = await Promise.all(burst.map(async (res) => (await res).status));

    expect(new Set(statuses)).toEqual(new Set([401]));
    expect((await storedLockout())?.failed_logins).toBe(MAX_FAILED_LOGINS);
    expect((await attempt(PASSWORD)).status).toBe(401);
  });

  it('a lockout does not affect existing sessions', async () => {
    const { token } = await login(ctx, USER, PASSWORD);
    await failLogins(MAX_FAILED_LOGINS);
    expect((await request(ctx, '/api/auth/me', { token })).status).toBe(200);
  });
});

describe('session', () => {
  it('me with a token → username; missing or malformed → 401', async () => {
    const { token } = await login(ctx, USER, PASSWORD);
    const me = await request(ctx, '/api/auth/me', { token });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ username: USER });

    expect((await request(ctx, '/api/auth/me')).status).toBe(401);
    expect((await request(ctx, '/api/auth/me', { token: 'short' })).status).toBe(401);
    const forged = await request(ctx, '/api/auth/me', { token: 'A'.repeat(43) });
    expect(forged.status).toBe(401);
    expect(await forged.json()).toEqual({ error: 'unauthorized' });
  });

  it('logout ends only the current session', async () => {
    const a = await login(ctx, USER, PASSWORD);
    const b = await login(ctx, USER, PASSWORD);
    const res = await request(ctx, '/api/auth/logout', { method: 'POST', token: a.token });
    expect(res.status).toBe(204);
    expect((await request(ctx, '/api/auth/me', { token: a.token })).status).toBe(401);
    expect((await request(ctx, '/api/auth/me', { token: b.token })).status).toBe(200);
  });

  it('logout-all ends every session', async () => {
    const a = await login(ctx, USER, PASSWORD);
    const b = await login(ctx, USER, PASSWORD);
    const res = await request(ctx, '/api/auth/logout-all', { method: 'POST', token: a.token });
    expect(res.status).toBe(204);
    expect((await request(ctx, '/api/auth/me', { token: a.token })).status).toBe(401);
    expect((await request(ctx, '/api/auth/me', { token: b.token })).status).toBe(401);
  });

  it('expired token → 401 and the session is deleted', async () => {
    const { token } = await login(ctx, USER, PASSWORD);
    ctx.clock.advance(SESSION_TTL_MS);
    expect((await request(ctx, '/api/auth/me', { token })).status).toBe(401);
    expect(await ctx.db.query('select id from sessions')).toEqual([]);
  });

  it('a session is extended on use, at most once a day', async () => {
    const { token, expiresAt } = await login(ctx, USER, PASSWORD);
    const storedExpiry = async () => {
      const [row] = await ctx.db.query<{ expires_at: number }>(
        'select expires_at::float8 as expires_at from sessions',
      );
      return row?.expires_at;
    };

    ctx.clock.advance(SESSION_REFRESH_INTERVAL_MS - 1);
    await request(ctx, '/api/auth/me', { token });
    expect(await storedExpiry()).toBe(expiresAt);

    ctx.clock.advance(1);
    await request(ctx, '/api/auth/me', { token });
    expect(await storedExpiry()).toBe(ctx.clock.now() + SESSION_TTL_MS);
  });

  it('an active session outlives the initial 90 days', async () => {
    const { token } = await login(ctx, USER, PASSWORD);
    ctx.clock.advance(SESSION_REFRESH_INTERVAL_MS);
    await request(ctx, '/api/auth/me', { token });

    ctx.clock.advance(SESSION_TTL_MS - 1);
    expect((await request(ctx, '/api/auth/me', { token })).status).toBe(200);
  });
});
