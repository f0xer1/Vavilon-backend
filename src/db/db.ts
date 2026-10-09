export type Row = Record<string, unknown>;

export interface Query {
  text: string;
  params?: unknown[];
}

export interface Db {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  transaction(queries: Query[]): Promise<Row[][]>;
}

export interface SqlExecutor {
  exec(sql: string): Promise<void>;
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

export async function inTransaction(
  executor: SqlExecutor,
  work: () => Promise<void>,
): Promise<void> {
  await executor.exec('begin');
  try {
    await work();
    await executor.exec('commit');
  } catch (error) {
    await executor.exec('rollback');
    throw error;
  }
}
