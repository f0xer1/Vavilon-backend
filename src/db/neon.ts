import { neon } from '@neondatabase/serverless';
import type { Db, Row } from './db.js';

export function createNeonDb(databaseUrl: string): Db {
  const sql = neon(databaseUrl);
  return {
    async query<T extends Row = Row>(text: string, params: unknown[] = []) {
      return (await sql.query(text, params)) as T[];
    },
    async transaction(queries) {
      const statements = queries.map((query) => sql.query(query.text, query.params ?? []));
      return (await sql.transaction(statements)) as Row[][];
    },
  };
}
