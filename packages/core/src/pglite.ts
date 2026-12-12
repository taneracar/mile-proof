import type { Db, Queryable } from './db.ts';

/** Anything with PGlite's query/transaction shape. Kept structural so core does not import PGlite. */
interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  transaction<T>(fn: (tx: { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }) => Promise<T>): Promise<T>;
}

export function pgliteDb(pg: PGliteLike): Db {
  return {
    query: (sql, params) => pg.query(sql, params),
    transaction: (fn) => pg.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params) } as Queryable)),
  };
}
