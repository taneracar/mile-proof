import type { Db } from './db.ts';
import { createService } from './service.ts';
import { createFleet, type Fleet, type VehicleSpec } from './simulator.ts';

const DAY = 24 * 3_600_000;
const HOUR = 3_600_000;

export const DEMO_DEVICE_SECRET = (deviceId: string) => `demo-secret-${deviceId}`;

const FIRST = ['Maya', 'Jordan', 'Luis', 'Priya', 'Sam', 'Ana', 'Devon', 'Kenji', 'Rosa', 'Eli', 'Tasha', 'Omar', 'Nina', 'Caleb', 'Ivy', 'Marco', 'Lena', 'Theo', 'Gabi', 'Ravi'];
const LAST = ['Reyes', 'Kim', 'Okafor', 'Shah', 'Lopez', 'Nguyen', 'Brooks', 'Sato', 'Diaz', 'Cohen', 'Moore', 'Haddad', 'Park', 'Ward', 'Chen', 'Silva', 'Fischer', 'Ortiz', 'Costa', 'Iyer'];
const CARS: [string, string][] = [['Toyota', 'Prius'], ['Honda', 'Civic'], ['Tesla', 'Model 3'], ['Toyota', 'Camry'], ['Hyundai', 'Ioniq 5'], ['Kia', 'Niro'], ['Ford', 'Escape'], ['Honda', 'CR-V'], ['Nissan', 'Leaf'], ['Subaru', 'Outback']];
const ROUTES = ['sunset', 'wilshire', 'abbot', 'dtla', 'melrose', 'culver'];

export interface DemoCampaigns {
  live: string;
  ended: string;
}

export interface SeedResult {
  campaigns: DemoCampaigns;
  /** Keeps the live campaign's cars moving after the seed. */
  liveFleet: Fleet;
  pings: number;
  /** The seed's "now" (rounded to the minute). Live simulation continues from here. */
  nowMs: number;
}

/**
 * Fills an empty database with a believable week: one campaign that ended two
 * days ago (with a case study), one live campaign, drivers at every onboarding
 * step. Every driver goes through the real signup and transition code, and every
 * ping through real ingest, so the demo exercises the same paths as production.
 */
export async function seedDemo(db: Db, opts: { nowMs: number; seed?: number; intervalSec?: number; onProgress?: (done: number, total: number) => void }): Promise<SeedResult> {
  const nowMs = Math.floor(opts.nowMs / 60_000) * 60_000;
  const interval = opts.intervalSec ?? 120;
  let clock = nowMs;
  const svc = createService(db, { now: () => new Date(clock) });
  let personIndex = 0;

  await db.query(`INSERT INTO brands (id, name) VALUES ('lumen', 'Lumen Skincare'), ('tidal', 'Tidal Radio')`);
  const ended = { id: 'tidal-launch', brand: 'tidal', name: 'Launch Week', start: nowMs - 6 * DAY, end: nowMs - 2 * DAY, goal: 140_000, budget: 9_500_00, rate: 14 };
  const live = { id: 'lumen-summer', brand: 'lumen', name: 'Summer Glow', start: nowMs - 3 * DAY, end: nowMs + 11 * DAY, goal: 650_000, budget: 31_000_00, rate: 15 };
  for (const c of [ended, live]) {
    await db.query(
      `INSERT INTO campaigns (id, brand_id, name, market, starts_at, ends_at, rate_cents_per_mile, impression_goal, budget_cents)
       VALUES ($1,$2,$3,'Los Angeles',$4,$5,$6,$7,$8)`,
      [c.id, c.brand, c.name, new Date(c.start).toISOString(), new Date(c.end).toISOString(), c.rate, c.goal, c.budget],
    );
  }
  for (let i = 1; i <= 20; i++) {
    const id = `dev-${String(i).padStart(2, '0')}`;
    await svc.createDevice(id, DEMO_DEVICE_SECRET(id));
  }

  async function newDriver(atMs: number) {
    clock = atMs;
    const i = personIndex++;
    const first = FIRST[i % FIRST.length]!;
    const last = LAST[(i * 7) % LAST.length]!;
    const [make, model] = CARS[i % CARS.length]!;
    return svc.signup({
      email: `${first}.${last}@example.com`.toLowerCase(),
      fullName: `${first} ${last}`,
      phone: `(310) 555-${String(1000 + i).slice(-4)}`,
      market: 'Los Angeles',
      vehicleMake: make,
      vehicleModel: model,
      vehicleYear: 2019 + (i % 6),
    });
  }

  async function activate(deviceId: string, campaignId: string, atMs: number) {
    const d = await newDriver(atMs - 30 * HOUR);
    clock = atMs - 26 * HOUR;
    await svc.transition(d.id, { to: 'approved', actor: 'ops@demo' });
    clock = atMs - 25 * HOUR;
    await svc.transition(d.id, { to: 'wrap_scheduled', actor: 'ops@demo', wrapAt: new Date(atMs - 2 * HOUR).toISOString() });
    clock = atMs - HOUR;
    await svc.transition(d.id, { to: 'active', actor: 'ops@demo', deviceId, campaignId });
  }

  function specs(from: number, count: number): VehicleSpec[] {
    return Array.from({ length: count }, (_, k) => ({
      deviceId: `dev-${String(from + k).padStart(2, '0')}`,
      routeId: ROUTES[(from + k) % ROUTES.length]!,
      shiftStart: 7 + ((from + k) % 4) * 0.75,
      shiftHours: 9 + ((from + k) % 3),
    }));
  }

  const endedSpecs = specs(1, 6);
  const liveSpecs = specs(7, 8);
  const total = ((ended.end - ended.start) / (interval * 1000)) * endedSpecs.length * 0.42 + ((nowMs - live.start) / (interval * 1000)) * liveSpecs.length * 0.42;
  let pings = 0;

  async function drive(fleet: Fleet, fromMs: number, toMs: number) {
    for (let t = fromMs; t < toMs; t += 6 * HOUR) {
      const until = Math.min(toMs, t + 6 * HOUR);
      const batches = fleet.advance(until, t === fromMs ? fromMs : undefined);
      clock = until;
      for (const b of batches) {
        const r = await svc.ingest(b.deviceId, { pings: b.pings });
        pings += r.accepted;
      }
      opts.onProgress?.(Math.min(pings, total), total);
    }
  }

  for (const s of endedSpecs) await activate(s.deviceId, ended.id, ended.start);
  await drive(createFleet({ seed: opts.seed ?? 7, vehicles: endedSpecs, intervalSec: interval, faults: true }), ended.start, ended.end);

  for (const s of liveSpecs) await activate(s.deviceId, live.id, live.start);
  const liveFleet = createFleet({ seed: (opts.seed ?? 7) + 1, vehicles: liveSpecs, intervalSec: interval, faults: true });
  await drive(liveFleet, live.start, nowMs);

  // A pipeline for the ops screen: people at each step.
  const applied = [await newDriver(nowMs - 20 * HOUR), await newDriver(nowMs - 9 * HOUR), await newDriver(nowMs - 2 * HOUR)];
  void applied;
  const approved = await newDriver(nowMs - 40 * HOUR);
  clock = nowMs - 30 * HOUR;
  await svc.transition(approved.id, { to: 'approved', actor: 'ops@demo' });
  const scheduled = await newDriver(nowMs - 50 * HOUR);
  clock = nowMs - 45 * HOUR;
  await svc.transition(scheduled.id, { to: 'approved', actor: 'ops@demo' });
  clock = nowMs - 44 * HOUR;
  await svc.transition(scheduled.id, { to: 'wrap_scheduled', actor: 'ops@demo', wrapAt: new Date(nowMs + 20 * HOUR).toISOString() });

  clock = nowMs;
  await svc.generateCaseStudy(ended.id);
  // Seeded notifications were for the past; mark them delivered.
  await db.query('UPDATE notifications SET sent_at = created_at');

  return { campaigns: { live: live.id, ended: ended.id }, liveFleet, pings, nowMs };
}
