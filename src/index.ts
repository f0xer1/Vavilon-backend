import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createNeonDb } from './db/neon.js';

const config = loadConfig(process.env);

export default createApp({ db: createNeonDb(config.databaseUrl), config });
