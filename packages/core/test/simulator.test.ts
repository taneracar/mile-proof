import { createFleet, createService, footTraffic, seedDemo } from '../src/index.ts';
import { freshDb, T0 } from './helpers.ts';

const vehicles = [
  { deviceId: 'a', routeId: 'sunset', shiftStart: 7, shiftHours: 10 },
  { deviceId: 'b', routeId: 'dtla', shiftStart: 8, shiftHours: 9 },
];

describe('fleet simulator', () => {
  it('is deterministic for a seed', () => {
    const run = () => createFleet({ seed: 3, vehicles, intervalSec: 60, faults: true }).advance(T0 + 3 * 3_600_000, T0);
    expect(run()).toEqual(run());
  });

  it('drives only during shifts unless told otherwise', () => {
    const night = Date.parse('2026-12-08T10:00:00Z'); // 2am in Los Angeles
    expect(createFleet({ seed: 1, vehicles, intervalSec: 60 }).advance(night + 3_600_000, night)).toEqual([]);
    const live = createFleet({ seed: 1, vehicles, intervalSec: 60, respectShifts: false }).advance(night + 3_600_000, night);
    expect(live.flatMap((b) => b.pings)).toHaveLength(2 * 61);
  });

  it('continues from where it stopped without repeating a tick', () => {
    const fleet = createFleet({ seed: 2, vehicles, intervalSec: 60 });
    const first = fleet.advance(T0 + 600_000, T0);
    const second = fleet.advance(T0 + 1_200_000);
    for (const id of ['a', 'b']) {
      const pings = [...first, ...second].filter((b) => b.deviceId === id).flatMap((b) => b.pings);
      expect(pings.map((p) => p.seq)).toEqual(pings.map((_, i) => i));
      const times = pings.map((p) => Date.parse(p.recordedAt));
      expect(times).toEqual(times.map((_, i) => T0 + i * 60_000));
    }
  });

  it('peaks foot traffic at lunch and the evening commute', () => {
    expect(footTraffic(18)).toBeGreaterThan(footTraffic(10));
    expect(footTraffic(12.5)).toBeGreaterThan(footTraffic(15));
    expect(footTraffic(3)).toBeLessThan(0.3);
  });
});

describe('demo seed', () => {
  jest.setTimeout(120_000);

  it('builds a week of data whose rollups match the raw pings', async () => {
    const { db, close } = await freshDb();
    try {
    const r = await seedDemo(db, { nowMs: T0, intervalSec: 240 });
    expect(r.pings).toBeGreaterThan(2000);

    for (const id of [r.campaigns.live, r.campaigns.ended]) {
      const raw = await db.query<{ pings: number; impressions: number }>(
        `SELECT count(*)::int AS pings, coalesce(sum(p.impressions), 0)::int AS impressions
           FROM pings p JOIN devices v ON v.id = p.device_id JOIN campaigns c ON c.id = v.campaign_id
          WHERE c.id = $1 AND p.recorded_at >= c.starts_at AND p.recorded_at < c.ends_at`,
        [id],
      );
      const rolled = await db.query<{ pings: number; impressions: number }>(
        `SELECT sum(pings)::int AS pings, sum(moving_impressions + parked_impressions)::int AS impressions FROM campaign_hourly WHERE campaign_id = $1`,
        [id],
      );
      expect(rolled.rows[0]).toEqual(raw.rows[0]);
    }

    const svc = createService(db, { now: () => new Date(T0) });
    const campaigns = await svc.listCampaigns();
    expect(campaigns.map((c) => [c.id, c.state])).toEqual([
      ['lumen-summer', 'live'],
      ['tidal-launch', 'ended'],
    ]);
    const ended = await svc.summary(r.campaigns.ended);
    expect(ended.totals.vehicles).toBe(6);
    // The fault injection shows up in the quality report.
    expect(Object.keys(ended.quality)).toEqual(expect.arrayContaining(['gps_jump', 'low_accuracy']));
    const pipeline = await svc.listDrivers();
    const counts = pipeline.reduce<Record<string, number>>((a, d) => ((a[d.status] = (a[d.status] ?? 0) + 1), a), {});
    expect(counts).toEqual({ active: 14, applied: 3, approved: 1, wrap_scheduled: 1 });
    expect(await svc.latestCaseStudy(r.campaigns.ended)).not.toBeNull();
    } finally {
      await close();
    }
  });
});
