import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { migrate, pgliteDb, type Db, type Migration } from '../src/index.ts';

export const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

export async function freshDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite();
  const db = pgliteDb(pg);
  await migrate(db, loadMigrations());
  return { db, close: () => pg.close() };
}

export const T0 = Date.parse('2026-12-08T18:00:00Z'); // 10am in Los Angeles

export function iso(ms: number) {
  return new Date(ms).toISOString();
}
