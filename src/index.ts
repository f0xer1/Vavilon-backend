import type { Hono } from 'hono';
import { loadConfig } from './config.js';
import { createApp } from './create-app.js';
import { createNeonDb } from './db/neon.js';
import type { AppEnv } from './types.js';

const config = loadConfig(process.env);

const app: Hono<AppEnv> = createApp({ db: createNeonDb(config.databaseUrl), config });

export default app;
