import type { Db, Query } from '../db/db.js';
import { MAX_PULL, type SyncRecord, type SyncRequest, type SyncResponse } from './schema.js';

interface StoredRecordRow extends Record<string, unknown> {
  collection: SyncRecord['collection'];
  id: string;
  data: Record<string, unknown>;
  updated_at: number;
  deleted_at: number | null;
  cursor: string;
}

const LOCK_USER_SQL = 'select pg_advisory_xact_lock(hashtext($1::text))';

const UPSERT_NEWER_SQL = `
  insert into records (user_id, collection, id, data, updated_at, deleted_at)
  select $1::uuid, incoming.collection, incoming.id, incoming.data, incoming.updated_at, incoming.deleted_at
    from jsonb_to_recordset($2::jsonb)
      as incoming(collection text, id text, data jsonb, updated_at bigint, deleted_at bigint)
  on conflict (user_id, collection, id) do update
     set data = excluded.data,
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at,
         version = nextval('records_version_seq')
   where records.updated_at < excluded.updated_at`;

const PULL_AFTER_CURSOR_SQL = `
  select collection, id, data,
         updated_at::float8 as updated_at,
         deleted_at::float8 as deleted_at,
         version::text as cursor
    from records
   where user_id = $1::uuid and version > $2::bigint
   order by version
   limit ${MAX_PULL + 1}`;

export async function syncRecords(
  db: Db,
  userId: string,
  request: SyncRequest,
): Promise<SyncResponse> {
  const changes = keepLatestVersions(request.changes);
  const queries: Query[] = [{ text: LOCK_USER_SQL, params: [userId] }];
  if (changes.length > 0) {
    queries.push({ text: UPSERT_NEWER_SQL, params: [userId, toRecordset(changes)] });
  }
  queries.push({ text: PULL_AFTER_CURSOR_SQL, params: [userId, request.cursor ?? '0'] });

  const results = await db.transaction(queries);
  const pulled = (results.at(-1) ?? []) as StoredRecordRow[];
  return toResponse(pulled, request.cursor);
}

export function keepLatestVersions(changes: SyncRecord[]): SyncRecord[] {
  const latest = new Map<string, SyncRecord>();
  for (const record of changes) {
    const key = `${record.collection}/${record.id}`;
    const current = latest.get(key);
    if (!current || record.updatedAt > current.updatedAt) latest.set(key, record);
  }
  return [...latest.values()];
}

function toRecordset(changes: SyncRecord[]): string {
  return JSON.stringify(
    changes.map((record) => ({
      collection: record.collection,
      id: record.id,
      data: record.data,
      updated_at: record.updatedAt,
      deleted_at: record.deletedAt,
    })),
  );
}

function toResponse(rows: StoredRecordRow[], requestCursor: string | null): SyncResponse {
  const page = rows.slice(0, MAX_PULL);
  return {
    cursor: page.at(-1)?.cursor ?? requestCursor,
    changes: page.map(toSyncRecord),
    hasMore: rows.length > MAX_PULL,
  };
}

function toSyncRecord(row: StoredRecordRow): SyncRecord {
  return {
    collection: row.collection,
    id: row.id,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    data: row.data,
  };
}
