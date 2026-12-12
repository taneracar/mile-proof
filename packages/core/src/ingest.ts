import { z } from 'zod';
import { cellOf, haversineMeters, hourStart } from './geo.ts';

export const pingSchema = z.object({
  seq: z.number().int().nonnegative(),
  recordedAt: z.iso.datetime({ offset: true }),
  lat: z.number(),
  lng: z.number(),
  speedMps: z.number().nonnegative().nullable().optional(),
  accuracyM: z.number().nonnegative().nullable().optional(),
  impressions: z.number().int().nonnegative().default(0),
});
export type PingInput = z.input<typeof pingSchema>;
export type Ping = z.output<typeof pingSchema>;

export const pingBatchSchema = z.object({ pings: z.array(pingSchema).min(1).max(500) });

/** Tuning knobs, named so the README and tests can point at them. */
export const RULES = {
  /** A segment longer than this in time starts a new track (car was off, or no signal). */
  maxGapSeconds: 600,
  /** About 100 mph. Faster than this between two fixes is a GPS jump, not driving. */
  maxSpeedMps: 45,
  /** Fixes worse than this do not add distance. */
  maxAccuracyM: 50,
  /** Below this the car counts as parked for impressions. */
  parkedBelowMps: 1,
  /** The camera cannot plausibly count more than this between two pings. */
  maxImpressionsPerPing: 500,
  maxFutureSkewMs: 5 * 60_000,
  maxAgeMs: 7 * 24 * 3_600_000,
} as const;

export type RejectReason = 'bad_coordinates' | 'future_timestamp' | 'too_old' | 'implausible_impressions';
export type QualityReason =
  | RejectReason
  | 'duplicate_upload'
  | 'late_ping'
  | 'gps_jump'
  | 'low_accuracy'
  | 'clock_skew'
  | 'signal_gap'
  | 'outside_campaign';

export interface TrackState {
  seq: number;
  atMs: number;
  lat: number;
  lng: number;
}

export interface CampaignWindow {
  id: string;
  startsAtMs: number;
  endsAtMs: number;
}

export interface HourlyDelta {
  hourMs: number;
  meters: number;
  movingImpressions: number;
  parkedImpressions: number;
  pings: number;
}

export interface CellDelta {
  cellLat: number;
  cellLng: number;
  impressions: number;
  pings: number;
}

export interface IngestPlan {
  /** Pings to store, in seq order. */
  store: Ping[];
  duplicates: number[];
  rejected: { seq: number; reason: RejectReason }[];
  /** Keyed by hour start (ms). Empty when the device is on no campaign. */
  hourly: Map<number, HourlyDelta>;
  cells: Map<string, CellDelta>;
  quality: Map<QualityReason, number>;
  /** New last in-order fix for the device; unchanged if nothing advanced it. */
  state: TrackState | null;
  meters: number;
}

function bump<K>(map: Map<K, number>, key: K, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

function rejectReason(p: Ping, nowMs: number): RejectReason | null {
  const okLat = p.lat >= -90 && p.lat <= 90;
  const okLng = p.lng >= -180 && p.lng <= 180;
  // (0, 0) is where an unset GPS fix lands, in the Gulf of Guinea.
  if (!okLat || !okLng || (p.lat === 0 && p.lng === 0)) return 'bad_coordinates';
  const at = Date.parse(p.recordedAt);
  if (at > nowMs + RULES.maxFutureSkewMs) return 'future_timestamp';
  if (at < nowMs - RULES.maxAgeMs) return 'too_old';
  if (p.impressions > RULES.maxImpressionsPerPing) return 'implausible_impressions';
  return null;
}

/**
 * Decides what a batch of pings does to the books, without touching the database:
 * which rows to store, how many meters and impressions each hour gains, what was
 * thrown away and why, and where the track now ends.
 *
 * `existingSeqs` are seqs of this batch already stored (a retried upload).
 */
export function planIngest(input: {
  pings: Ping[];
  existingSeqs: Set<number>;
  state: TrackState | null;
  campaign: CampaignWindow | null;
  nowMs: number;
}): IngestPlan {
  const plan: IngestPlan = {
    store: [],
    duplicates: [],
    rejected: [],
    hourly: new Map(),
    cells: new Map(),
    quality: new Map(),
    state: input.state,
    meters: 0,
  };

  const seen = new Set<number>();
  for (const p of [...input.pings].sort((a, b) => a.seq - b.seq)) {
    if (input.existingSeqs.has(p.seq) || seen.has(p.seq)) {
      plan.duplicates.push(p.seq);
      bump(plan.quality, 'duplicate_upload');
      continue;
    }
    seen.add(p.seq);
    const reason = rejectReason(p, input.nowMs);
    if (reason) {
      plan.rejected.push({ seq: p.seq, reason });
      bump(plan.quality, reason);
      continue;
    }
    plan.store.push(p);
  }

  let state = input.state;
  for (const p of plan.store) {
    const atMs = Date.parse(p.recordedAt);
    let meters = 0;
    let derivedSpeed: number | null = null;
    let trustLocation = true;

    if (!state) {
      state = { seq: p.seq, atMs, lat: p.lat, lng: p.lng };
    } else if (p.seq < state.seq) {
      // Arrived after newer pings (offline backlog flushed out of order). Its
      // impressions still count; the distance was already covered by the newer fix.
      bump(plan.quality, 'late_ping');
    } else {
      const dt = (atMs - state.atMs) / 1000;
      const d = haversineMeters(state.lat, state.lng, p.lat, p.lng);
      if (dt <= 0) {
        bump(plan.quality, 'clock_skew');
        state = { seq: p.seq, atMs, lat: p.lat, lng: p.lng };
      } else if (dt > RULES.maxGapSeconds) {
        bump(plan.quality, 'signal_gap');
        state = { seq: p.seq, atMs, lat: p.lat, lng: p.lng };
      } else if (d / dt > RULES.maxSpeedMps) {
        // Keep the last good fix: the next real fix measures from there.
        bump(plan.quality, 'gps_jump');
        trustLocation = false;
      } else if ((p.accuracyM ?? 0) > RULES.maxAccuracyM) {
        bump(plan.quality, 'low_accuracy');
        trustLocation = false;
      } else {
        meters = d;
        derivedSpeed = d / dt;
        state = { seq: p.seq, atMs, lat: p.lat, lng: p.lng };
      }
    }
    plan.meters += meters;

    const c = input.campaign;
    if (!c) continue;
    if (atMs < c.startsAtMs || atMs >= c.endsAtMs) {
      bump(plan.quality, 'outside_campaign');
      continue;
    }

    const speed = p.speedMps ?? derivedSpeed ?? 0;
    const parked = speed < RULES.parkedBelowMps;
    const hourMs = hourStart(atMs);
    const h = plan.hourly.get(hourMs) ?? { hourMs, meters: 0, movingImpressions: 0, parkedImpressions: 0, pings: 0 };
    h.meters += meters;
    h.pings += 1;
    if (parked) h.parkedImpressions += p.impressions;
    else h.movingImpressions += p.impressions;
    plan.hourly.set(hourMs, h);

    if (trustLocation) {
      const { cellLat, cellLng } = cellOf(p.lat, p.lng);
      const key = `${cellLat}:${cellLng}`;
      const cell = plan.cells.get(key) ?? { cellLat, cellLng, impressions: 0, pings: 0 };
      cell.impressions += p.impressions;
      cell.pings += 1;
      plan.cells.set(key, cell);
    }
  }
  plan.state = state;
  return plan;
}
