import { createHash } from 'node:crypto';
import type { Db } from '../db/db.js';
import type { ModelAnswer } from './ask.js';
import type { LookupRequest } from './schema.js';

export const DAILY_MODEL_CALLS = 300;
const PROMPT_VERSION = 1;

export function lookupKey({ lang, target, sentence, word }: LookupRequest): string {
  const parts = [PROMPT_VERSION, lang, target, sentence, word?.start ?? null, word?.text ?? null];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export async function findLookup(db: Db, key: string): Promise<unknown> {
  const [row] = await db.query<{ result: unknown }>('select result from lookups where key = $1', [
    key,
  ]);
  return row?.result;
}

export async function saveLookup(
  db: Db,
  key: string,
  answer: ModelAnswer<unknown>,
  now: number,
): Promise<void> {
  await db.query(
    `insert into lookups (key, result, model, created_at)
     values ($1, $2::jsonb, $3, $4)
     on conflict (key) do nothing`,
    [key, JSON.stringify(answer.result), answer.model, now],
  );
}

const RESERVE_MODEL_CALL_SQL = `
  insert into lookup_usage as usage (user_id, day, model_calls)
  values ($1::uuid, $2, 1)
  on conflict (user_id, day) do update
     set model_calls = usage.model_calls + 1
   where usage.model_calls < $3::int
  returning model_calls`;

export async function reserveModelCall(db: Db, userId: string, now: number): Promise<boolean> {
  const day = new Date(now).toISOString().slice(0, 10);
  const reserved = await db.query(RESERVE_MODEL_CALL_SQL, [userId, day, DAILY_MODEL_CALLS]);
  return reserved.length > 0;
}
