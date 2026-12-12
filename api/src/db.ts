import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { pgliteDb, type Db } from '@mile-proof/core';

/** node-postgres pool as a Db. Each transaction gets its own client. */
export function postgresDb(pool: pg.Pool): Db {
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({ query: (sql, params) => client.query(sql, params as unknown[]) as never });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

/** Real Postgres when DATABASE_URL is set, otherwise PGlite (in memory, or on disk at PGLITE_DIR). */
export async function openDb(env: NodeJS.ProcessEnv = process.env): Promise<{ db: Db; kind: string; close: () => Promise<void> }> {
  if (env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: Number(env.PG_POOL_MAX ?? 10) });
    return { db: postgresDb(pool), kind: 'postgres', close: () => pool.end() };
  }
  const lite = new PGlite(env.PGLITE_DIR);
  return { db: pgliteDb(lite), kind: env.PGLITE_DIR ? `pglite:${env.PGLITE_DIR}` : 'pglite:memory', close: () => lite.close() };
}

