import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware.js';
import { errors } from '../http/errors.js';
import { parseBody } from '../http/parse-body.js';
import type { AppDeps, AppEnv } from '../types.js';
import { SyncRequestSchema } from './schema.js';
import { syncRecords } from './store.js';

export function syncRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.use('*', requireAuth(deps));

  app.post('/', async (c) => {
    const request = await parseBody(c, SyncRequestSchema);
    if (!request) return c.json(errors.badRequest, 400);
    return c.json(await syncRecords(deps.db, c.get('auth').userId, request));
  });

  return app;
}
