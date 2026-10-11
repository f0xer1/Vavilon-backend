import { Hono } from 'hono';
import { authRoutes } from './auth/routes.js';
import type { Db } from './db/db.js';
import {
  corsFor,
  handleError,
  limitBodySize,
  noStore,
  notFound,
  strictSecurityHeaders,
} from './http/middleware.js';
import type { Complete } from './lookup/groq.js';
import { lookupRoutes } from './lookup/routes.js';
import { syncRoutes } from './sync/routes.js';
import type { AppDeps, AppEnv, Clock } from './types.js';

export interface CreateAppOptions {
  db: Db;
  config: { frontendOrigins: string[] };
  now?: Clock;
  complete?: Complete | null;
}

export function createApp({ db, config, now = Date.now, complete = null }: CreateAppOptions) {
  const deps: AppDeps = { db, config, now, complete };
  const app = new Hono<AppEnv>();

  app.use('*', noStore());
  app.use('*', corsFor(config.frontendOrigins));
  app.use('*', strictSecurityHeaders());
  app.use('*', limitBodySize());

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/auth', authRoutes(deps));
  app.route('/api/sync', syncRoutes(deps));
  app.route('/api/lookup', lookupRoutes(deps));

  app.notFound(notFound);
  app.onError(handleError);

  return app;
}
