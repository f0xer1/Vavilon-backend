import type { Db } from './db/db.js';

export type Clock = () => number;

export interface AuthContext {
  userId: string;
  sessionId: string;
  username: string;
}

export interface AppEnv {
  Variables: {
    auth: AuthContext;
  };
}

export interface AppDeps {
  db: Db;
  config: { frontendOrigins: string[] };
  now: Clock;
}
