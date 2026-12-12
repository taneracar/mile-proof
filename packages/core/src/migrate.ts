import type { Db } from './db.ts';

export interface Migration {
  /** File name, e.g. "001_init.sql". The number prefix fixes the order. */
  name: string;
  sql: string;
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export class MigrationDriftError extends Error {
  constructor(name: string) {
    super(`Migration ${name} was changed after it was applied. Add a new migration instead of editing an old one.`);
    this.name = 'MigrationDriftError';
  }
}

/** FNV-1a over the SQL text. Not for security, only to notice an edited migration. */
export function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const NAME = /^(\d{3,})_[a-z0-9_]+\.sql$/;

/**
 * Applies pending migrations in order, each in its own transaction, and records
 * them in schema_migrations. Refuses to run if an applied file was edited.
 */
export async function migrate(db: Db, migrations: Migration[]): Promise<MigrationResult> {
  for (const m of migrations) {
    if (!NAME.test(m.name)) throw new Error(`Bad migration name: ${m.name} (want 001_some_name.sql)`);
  }
  const sorted = [...migrations].sort((a, b) => a.name.localeCompare(b.name));
  const versions = sorted.map((m) => m.name.split('_')[0]);
  if (new Set(versions).size !== versions.length) throw new Error('Two migrations share a version number');

  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await db.query<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations');
  const done = new Map(rows.map((r) => [r.name, r.checksum]));

  const result: MigrationResult = { applied: [], skipped: [] };
  for (const m of sorted) {
    const sum = checksum(m.sql);
    const previous = done.get(m.name);
    if (previous !== undefined) {
      if (previous !== sum) throw new MigrationDriftError(m.name);
      result.skipped.push(m.name);
      continue;
    }
    await db.transaction(async (tx) => {
      for (const statement of splitStatements(m.sql)) await tx.query(statement);
      await tx.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [m.name, sum]);
    });
    result.applied.push(m.name);
  }
  return result;
}

/** Splits on semicolons at line ends. Migrations here use no functions with bodies. */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
}
