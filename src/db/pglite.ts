import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { Db, Row, SqlExecutor } from './db.js';

export const LOCAL_DATA_DIR = fileURLToPath(new URL('../../.data/pglite', import.meta.url));

export function openLocalPglite(): PGlite {
  mkdirSync(LOCAL_DATA_DIR, { recursive: true });
  return new PGlite(LOCAL_DATA_DIR);
}

export function createPgliteDb(pg: PGlite): Db {
  return {
    async query<T extends Row = Row>(text: string, params: unknown[] = []) {
      return (await pg.query<T>(text, params)).rows;
    },
    async transaction(queries) {
      return pg.transaction(async (tx) => {
        const results: Row[][] = [];
        for (const query of queries) {
          const { rows } = await tx.query<Row>(query.text, query.params ?? []);
          results.push(rows);
        }
        return results;
      });
    },
  };
}

export function pgliteExecutor(pg: PGlite): SqlExecutor {
  return {
    async exec(sql) {
      await pg.exec(sql);
    },
    async query<T extends Row = Row>(text: string, params: unknown[] = []) {
      return (await pg.query<T>(text, params)).rows;
    },
  };
}
