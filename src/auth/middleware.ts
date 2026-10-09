import { createMiddleware } from 'hono/factory';
import { errors } from '../http/errors.js';
import type { AppDeps, AppEnv } from '../types.js';
import {
  deleteSession,
  extendSession,
  findSessionByTokenHash,
  isDueForExtension,
  isExpired,
} from './sessions.js';
import { hashToken, readBearerToken } from './token.js';

export function requireAuth({ db, now }: AppDeps) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const token = readBearerToken(c.req.header('authorization'));
    const session = token ? await findSessionByTokenHash(db, hashToken(token)) : undefined;
    if (!session) return c.json(errors.unauthorized, 401);

    const time = now();
    if (isExpired(session, time)) {
      await deleteSession(db, session.id);
      return c.json(errors.unauthorized, 401);
    }
    if (isDueForExtension(session, time)) {
      await extendSession(db, session.id, time);
    }

    c.set('auth', { userId: session.userId, sessionId: session.id, username: session.username });
    await next();
  });
}
