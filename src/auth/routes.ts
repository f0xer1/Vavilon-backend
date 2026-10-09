import { Hono } from 'hono';
import { z } from 'zod';
import { errors } from '../http/errors.js';
import { parseBody } from '../http/parse-body.js';
import type { AppDeps, AppEnv } from '../types.js';
import { login } from './login.js';
import { requireAuth } from './middleware.js';
import { warmUpDummyPasswordHash } from './password.js';
import { deleteAllSessions, deleteSession } from './sessions.js';

const LoginBodySchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(1024),
});

export function authRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const authenticated = requireAuth(deps);
  warmUpDummyPasswordHash();

  app.post('/login', async (c) => {
    const body = await parseBody(c, LoginBodySchema);
    if (!body) return c.json(errors.badRequest, 400);

    const session = await login(deps, { ...body, userAgent: c.req.header('user-agent') });
    if (!session) return c.json(errors.invalidCredentials, 401);
    return c.json(session);
  });

  app.get('/me', authenticated, (c) => c.json({ username: c.get('auth').username }));

  app.post('/logout', authenticated, async (c) => {
    await deleteSession(deps.db, c.get('auth').sessionId);
    return c.body(null, 204);
  });

  app.post('/logout-all', authenticated, async (c) => {
    await deleteAllSessions(deps.db, c.get('auth').userId);
    return c.body(null, 204);
  });

  return app;
}
