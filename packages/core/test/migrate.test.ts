import { PGlite } from '@electric-sql/pglite';
import { checksum, migrate, MigrationDriftError, pgliteDb, splitStatements } from '../src/index.ts';
import { loadMigrations } from './helpers.ts';

describe('migrate', () => {
  it('applies every migration once, in order, and skips them on the next run', async () => {
    const pg = new PGlite();
    const db = pgliteDb(pg);
    const all = loadMigrations();
    const first = await migrate(db, [...all].reverse());
    expect(first.applied).toEqual(all.map((m) => m.name).sort());
    const second = await migrate(db, all);
    expect(second).toEqual({ applied: [], skipped: first.applied });
    const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
    expect(rows.map((r) => r.name)).toEqual(first.applied);
    await pg.close();
  });

  it('refuses to run when an applied migration was edited', async () => {
    const pg = new PGlite();
    const db = pgliteDb(pg);
    const all = loadMigrations();
    await migrate(db, all);
    const edited = all.map((m, i) => (i === 0 ? { ...m, sql: `${m.sql}\n-- sneaky edit` } : m));
    await expect(migrate(db, edited)).rejects.toBeInstanceOf(MigrationDriftError);
    await pg.close();
  });

  it('rolls back a failing migration completely', async () => {
    const pg = new PGlite();
    const db = pgliteDb(pg);
    const bad = { name: '900_half.sql', sql: 'CREATE TABLE half_done (id int);\nSELECT * FROM missing_table;' };
    await expect(migrate(db, [bad])).rejects.toThrow();
    const { rows } = await db.query("SELECT to_regclass('half_done') AS t");
    expect(rows[0]).toEqual({ t: null });
    const applied = await db.query('SELECT name FROM schema_migrations');
    expect(applied.rows).toEqual([]);
    await pg.close();
  });

  it('rejects badly named or clashing migrations before touching the database', async () => {
    const pg = new PGlite();
    const db = pgliteDb(pg);
    await expect(migrate(db, [{ name: 'init.sql', sql: '' }])).rejects.toThrow(/Bad migration name/);
    await expect(migrate(db, [{ name: '001_a.sql', sql: '' }, { name: '001_b.sql', sql: '' }])).rejects.toThrow(/share a version/);
    await pg.close();
  });

  it('splits statements and drops comment lines', () => {
    expect(splitStatements('-- hi\nCREATE TABLE a (x int);\n\nCREATE INDEX i ON a (x);\n')).toEqual(['CREATE TABLE a (x int)', 'CREATE INDEX i ON a (x)']);
    expect(checksum('a')).not.toBe(checksum('b'));
  });
});
