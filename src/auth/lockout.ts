import type { Db, Query } from '../db/db.js';

export const MAX_FAILED_LOGINS = 5;

const MINUTE_MS = 60_000;
const MAX_LOCK_MINUTES = 15;

export function lockDurationMs(failedLogins: number): number {
  if (failedLogins < MAX_FAILED_LOGINS) return 0;
  const minutes = 2 ** (failedLogins - MAX_FAILED_LOGINS);
  return Math.min(minutes, MAX_LOCK_MINUTES) * MINUTE_MS;
}

export function isLocked(lockedUntil: number | null, now: number): boolean {
  return lockedUntil !== null && lockedUntil > now;
}

export async function registerFailedLogin(db: Db, userId: string, now: number): Promise<void> {
  const [row] = await db.query<{ failed_logins: number }>(
    'update users set failed_logins = failed_logins + 1 where id = $1 returning failed_logins',
    [userId],
  );
  const lockMs = lockDurationMs(row?.failed_logins ?? 0);
  if (lockMs === 0) return;
  await db.query('update users set locked_until = $2 where id = $1', [userId, now + lockMs]);
}

export function clearFailedLoginsQuery(userId: string): Query {
  return {
    text: 'update users set failed_logins = 0, locked_until = null where id = $1',
    params: [userId],
  };
}
