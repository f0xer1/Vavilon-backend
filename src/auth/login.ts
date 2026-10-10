import type { Db } from '../db/db.js';
import type { AppDeps } from '../types.js';
import { clearLockoutQuery, reserveLoginAttempt } from './lockout.js';
import { runDummyPasswordCheck, verifyPassword } from './password.js';
import { insertSessionQuery } from './sessions.js';
import { generateToken, hashToken, SESSION_TTL_MS } from './token.js';

export interface LoginAttempt {
  username: string;
  password: string;
  userAgent: string | undefined;
}

export interface LoginSuccess {
  token: string;
  username: string;
  expiresAt: number;
}

interface UserRow extends Record<string, unknown> {
  id: string;
  username: string;
  password_hash: string;
}

export async function login(
  { db, now }: AppDeps,
  attempt: LoginAttempt,
): Promise<LoginSuccess | null> {
  if (!(await reserveLoginAttempt(db, now()))) return null;

  const user = await findUser(db, attempt.username);
  if (!user) {
    await runDummyPasswordCheck(attempt.password);
    return null;
  }
  if (!(await verifyPassword(attempt.password, user.password_hash))) return null;

  const token = generateToken();
  const createdAt = now();
  await db.transaction([
    clearLockoutQuery(),
    insertSessionQuery({
      userId: user.id,
      tokenHash: hashToken(token),
      userAgent: attempt.userAgent,
      createdAt,
    }),
  ]);
  return { token, username: user.username, expiresAt: createdAt + SESSION_TTL_MS };
}

async function findUser(db: Db, username: string): Promise<UserRow | undefined> {
  const [user] = await db.query<UserRow>(
    'select id, username, password_hash from users where username = $1',
    [username],
  );
  return user;
}
