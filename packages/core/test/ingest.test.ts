import { planIngest, RULES, type Ping } from '../src/index.ts';
import { iso, T0 } from './helpers.ts';

// About 0.001 deg of latitude = 111 m.
function ping(seq: number, secondsAfter: number, latOffset: number, extra: Partial<Ping> = {}): Ping {
  return { seq, recordedAt: iso(T0 + secondsAfter * 1000), lat: 34.05 + latOffset, lng: -118.25, impressions: 2, ...extra };
}

const campaign = { id: 'c1', startsAtMs: T0 - 3_600_000, endsAtMs: T0 + 3_600_000 };
const base = { existingSeqs: new Set<number>(), state: null, campaign, nowMs: T0 + 600_000 };

describe('planIngest', () => {
  it('adds distance between in-order fixes and folds impressions into the hour', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 0, 0), ping(1, 30, 0.001), ping(2, 60, 0.002)] });
    expect(plan.store.map((p) => p.seq)).toEqual([0, 1, 2]);
    expect(plan.meters).toBeGreaterThan(220);
    expect(plan.meters).toBeLessThan(225);
    const [hour] = [...plan.hourly.values()];
    expect(hour).toMatchObject({ pings: 3, movingImpressions: 4, parkedImpressions: 2 }); // first fix has no speed yet
    expect(plan.state).toMatchObject({ seq: 2 });
  });

  it('sorts a shuffled batch by seq before measuring', () => {
    const plan = planIngest({ ...base, pings: [ping(2, 60, 0.002), ping(0, 0, 0), ping(1, 30, 0.001)] });
    expect(plan.meters).toBeGreaterThan(220);
    expect(plan.quality.size).toBe(0);
  });

  it('treats retried and repeated seqs as duplicates, never as new data', () => {
    const plan = planIngest({ ...base, existingSeqs: new Set([0]), pings: [ping(0, 0, 0), ping(1, 30, 0.001), ping(1, 30, 0.001)] });
    expect(plan.duplicates).toEqual([0, 1]);
    expect(plan.store.map((p) => p.seq)).toEqual([1]);
    expect(plan.quality.get('duplicate_upload')).toBe(2);
  });

  it('drops a GPS jump from distance and the map but keeps its impressions', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 0, 0), ping(1, 30, 0.05), ping(2, 60, 0.002)] });
    expect(plan.quality.get('gps_jump')).toBe(1);
    // Distance runs from the last good fix (seq 0) straight to seq 2.
    expect(plan.meters).toBeGreaterThan(220);
    expect(plan.meters).toBeLessThan(225);
    const cellPings = [...plan.cells.values()].reduce((a, c) => a + c.pings, 0);
    expect(cellPings).toBe(2);
    const imps = [...plan.hourly.values()].reduce((a, h) => a + h.movingImpressions + h.parkedImpressions, 0);
    expect(imps).toBe(6);
  });

  it('does not add distance from fixes with poor accuracy', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 0, 0), ping(1, 30, 0.001, { accuracyM: RULES.maxAccuracyM + 1 })] });
    expect(plan.meters).toBe(0);
    expect(plan.quality.get('low_accuracy')).toBe(1);
  });

  it('starts a new track after a long silence instead of drawing a straight line', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 0, 0), ping(1, RULES.maxGapSeconds + 1, 0.01)] });
    expect(plan.meters).toBe(0);
    expect(plan.quality.get('signal_gap')).toBe(1);
    expect(plan.state).toMatchObject({ seq: 1 });
  });

  it('counts late pings for impressions only and keeps the newer track end', () => {
    const state = { seq: 10, atMs: T0 + 300_000, lat: 34.06, lng: -118.25 };
    const plan = planIngest({ ...base, state, pings: [ping(4, 120, 0.004), ping(5, 150, 0.005)] });
    expect(plan.meters).toBe(0);
    expect(plan.quality.get('late_ping')).toBe(2);
    expect(plan.state).toBe(state);
    expect([...plan.hourly.values()][0]!.pings).toBe(2);
  });

  it('flags a clock that runs backwards', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 60, 0), ping(1, 30, 0.001)] });
    expect(plan.quality.get('clock_skew')).toBe(1);
    expect(plan.meters).toBe(0);
  });

  it('rejects impossible pings and stores none of them', () => {
    const plan = planIngest({
      ...base,
      pings: [
        ping(0, 0, 0, { lat: 0, lng: 0 }),
        ping(1, 0, 0, { lat: 91 }),
        ping(2, 3600, 0),
        ping(3, -8 * 24 * 3600, 0),
        ping(4, 0, 0, { impressions: RULES.maxImpressionsPerPing + 1 }),
      ],
    });
    expect(plan.store).toEqual([]);
    expect(plan.rejected.map((r) => r.reason)).toEqual(['bad_coordinates', 'bad_coordinates', 'future_timestamp', 'too_old', 'implausible_impressions']);
  });

  it('keeps pings outside the campaign window out of the rollups', () => {
    const plan = planIngest({ ...base, pings: [ping(0, -2 * 3600, 0), ping(1, 0, 0)] });
    expect(plan.store).toHaveLength(2);
    expect(plan.quality.get('outside_campaign')).toBe(1);
    expect([...plan.hourly.values()].reduce((a, h) => a + h.pings, 0)).toBe(1);
  });

  it('builds no rollups for a device that is on no campaign', () => {
    const plan = planIngest({ ...base, campaign: null, pings: [ping(0, 0, 0), ping(1, 30, 0.001)] });
    expect(plan.hourly.size).toBe(0);
    expect(plan.meters).toBeGreaterThan(100);
  });

  it('counts a stopped car as parked using the reported speed', () => {
    const plan = planIngest({ ...base, pings: [ping(0, 0, 0, { speedMps: 0, impressions: 5 }), ping(1, 30, 0.0001, { speedMps: 0.2, impressions: 3 })] });
    expect([...plan.hourly.values()][0]).toMatchObject({ parkedImpressions: 8, movingImpressions: 0 });
  });
});
