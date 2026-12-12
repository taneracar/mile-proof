import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import type { Migration } from '@mile-proof/core';

export function migrationsDir(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@mile-proof/core/package.json')), 'migrations');
}

export function loadMigrations(dir = migrationsDir()): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}
