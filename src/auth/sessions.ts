import type { Db, Query } from '../db/db.js';
import { SESSION_REFRESH_INTERVAL_MS, SESSION_TTL_MS } from './token.js';

const MAX_USER_AGENT_LENGTH = 256;

export interface Session {
  id: string;
  userId: string;
  username: string;
  lastSeenAt: number;
  expiresAt: number;
}

interface SessionRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  username: string;
  last_seen_at: number;
  expires_at: number;
}

export interface NewSession {
  userId: string;
  tokenHash: string;
  userAgent: string | undefined;
  createdAt: number;
}

export function insertSessionQuery(session: NewSession): Query {
  return {
    text: `insert into sessions (user_id, token_hash, user_agent, created_at, last_seen_at, expires_at)
           values ($1, $2, $3, $4, $4, $5)`,
    params: [
      session.userId,
      session.tokenHash,
      session.userAgent?.slice(0, MAX_USER_AGENT_LENGTH) ?? null,
      session.createdAt,
      session.createdAt + SESSION_TTL_MS,
    ],
  };
}

export async function findSessionByTokenHash(
  db: Db,
  tokenHash: string,
): Promise<Session | undefined> {
  const [row] = await db.query<SessionRow>(
    `select s.id, s.user_id, u.username,
            s.last_seen_at::float8 as last_seen_at, s.expires_at::float8 as expires_at
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [tokenHash],
  );
  if (!row) return undefined;
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
  };
}

export function isExpired(session: Session, now: number): boolean {
  return session.expiresAt <= now;
}

export function isDueForExtension(session: Session, now: number): boolean {
  return now - session.lastSeenAt >= SESSION_REFRESH_INTERVAL_MS;
}

export async function extendSession(db: Db, sessionId: string, now: number): Promise<void> {
  await db.query('update sessions set last_seen_at = $2, expires_at = $3 where id = $1', [
    sessionId,
    now,
    now + SESSION_TTL_MS,
  ]);
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db.query('delete from sessions where id = $1', [sessionId]);
}

export async function deleteAllSessions(db: Db, userId: string): Promise<void> {
  await db.query('delete from sessions where user_id = $1', [userId]);
}
