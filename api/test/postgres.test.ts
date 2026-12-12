/**
 * Runs against a real PostgreSQL when DATABASE_URL is set (CI starts one).
 * Proves the migrations and the node-postgres adapter, not just PGlite.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { createService, migrate } from '@mile-proof/core';
import { postgresDb } from '../src/db.ts';

const url = process.env.DATABASE_URL;
const maybe = url ? describe : describe.skip;
const dir = join(__dirname, '..', '..', 'packages', 'core', 'migrations');
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));

maybe('real PostgreSQL', () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 5 });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  });
  afterAll(() => pool.end());

  it('applies the migrations and runs onboarding and ingest end to end', async () => {
    const db = postgresDb(pool);
    expect((await migrate(db, migrations)).applied).toHaveLength(migrations.length);
    expect((await migrate(db, migrations)).applied).toHaveLength(0);

    const T0 = Date.now();
    const svc = createService(db, { now: () => new Date(T0) });
    await db.query(`INSERT INTO brands VALUES ('b1', 'Acme')`);
    await db.query(`INSERT INTO campaigns VALUES ('c1', 'b1', 'Spring', 'Los Angeles', now() - interval '1 day', now() + interval '1 day', 20, 1000, 50000)`);
    await svc.createDevice('dev-1', 's');
    const d = await svc.signup({ email: 'a@example.com', fullName: 'Ana Diaz', phone: '3105550100', market: 'Los Angeles', vehicleMake: 'Kia', vehicleModel: 'Niro', vehicleYear: 2022 });
    await svc.transition(d.id, { to: 'approved', actor: 'ops' });
    await svc.transition(d.id, { to: 'wrap_scheduled', actor: 'ops', wrapAt: new Date(T0 + 3_600_000).toISOString() });
    await svc.transition(d.id, { to: 'active', actor: 'ops', deviceId: 'dev-1', campaignId: 'c1' });

    const pings = Array.from({ length: 12 }, (_, i) => ({ seq: i, recordedAt: new Date(T0 - 360_000 + i * 30_000).toISOString(), lat: 34.05 + i * 0.001, lng: -118.25, impressions: 2 }));
    // Two uploads at once on two pooled connections: the row lock must serialise them.
    await Promise.all([svc.ingest('dev-1', { pings: pings.slice(0, 6) }), svc.ingest('dev-1', { pings: pings.slice(6) })]);
    const s = await svc.summary('c1');
    expect(s.totals.impressions).toBe(24);
    const { rows } = await pool.query('SELECT last_seq::int AS last_seq FROM devices');
    expect(rows[0].last_seq).toBe(11);

    const cs = await svc.generateCaseStudy('c1');
    expect(cs.version).toBe(1);
    expect((await svc.earnings(d.id)).totalCents).toBeGreaterThan(0);
  });

  it('rolls a failed transaction back', async () => {
    const db = postgresDb(pool);
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`INSERT INTO brands VALUES ('b2', 'Temp')`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM brands WHERE id = 'b2'`);
    expect(rows[0].n).toBe(0);
  });
});
