import type { Db, Query } from '../db/db.js';

export const MAX_FAILED_LOGINS = 5;

const MINUTE_MS = 60_000;
const MAX_LOCK_MINUTES = 15;

const RESERVE_ATTEMPT_SQL = `
  update login_lockout
     set failed_logins = failed_logins + 1,
         locked_until = case
           when failed_logins + 1 >= $2::int
           then $1::bigint + least(power(2, failed_logins + 1 - $2::int), $3::int)::bigint * $4::bigint
         end
   where locked_until is null or locked_until <= $1::bigint
  returning failed_logins`;

export async function reserveLoginAttempt(db: Db, now: number): Promise<boolean> {
  const reserved = await db.query(RESERVE_ATTEMPT_SQL, [
    now,
    MAX_FAILED_LOGINS,
    MAX_LOCK_MINUTES,
    MINUTE_MS,
  ]);
  return reserved.length > 0;
}

export function clearLockoutQuery(): Query {
  return { text: 'update login_lockout set failed_logins = 0, locked_until = null' };
}
