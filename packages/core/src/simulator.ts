import { haversineMeters } from './geo.ts';
import type { PingInput } from './ingest.ts';

/** Small seeded PRNG (mulberry32) so every demo and test run sees the same city. */
export function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min: number, max: number) => min + (max - min) * next(),
    chance: (p: number) => next() < p,
    /** Poisson sample (Knuth); fine for the small means used here. */
    poisson(mean: number) {
      if (mean <= 0) return 0;
      if (mean > 60) return Math.max(0, Math.round(mean + Math.sqrt(mean) * (next() + next() + next() - 1.5) * 2));
      const l = Math.exp(-mean);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= next();
      } while (p > l);
      return k - 1;
    },
  };
}
export type Rng = ReturnType<typeof createRng>;

export interface Route {
  id: string;
  name: string;
  /** How busy the sidewalks are, 1 = average. */
  density: number;
  points: [lat: number, lng: number][];
}

/** Hand-placed waypoints along real LA corridors. Straight lines between them are close enough at city zoom. */
export const LA_ROUTES: Route[] = [
  { id: 'sunset', name: 'Sunset Blvd', density: 1.3, points: [[34.0905, -118.3856], [34.0981, -118.3626], [34.0977, -118.329], [34.0911, -118.2975], [34.0778, -118.2606]] },
  { id: 'wilshire', name: 'Wilshire Blvd', density: 1.2, points: [[34.0263, -118.4977], [34.0438, -118.4568], [34.0595, -118.4182], [34.0637, -118.3768], [34.0623, -118.3446], [34.0618, -118.3089], [34.0525, -118.264]] },
  { id: 'abbot', name: 'Venice to Santa Monica', density: 1.4, points: [[33.9902, -118.4655], [33.9953, -118.4722], [34.0076, -118.4887], [34.0158, -118.4961], [34.0195, -118.4912]] },
  { id: 'dtla', name: 'Downtown loop', density: 1.5, points: [[34.0522, -118.2437], [34.0466, -118.2516], [34.0407, -118.2563], [34.0336, -118.257], [34.0403, -118.2324], [34.0478, -118.2389], [34.0522, -118.2437]] },
  { id: 'melrose', name: 'Melrose Ave', density: 1.1, points: [[34.0838, -118.3765], [34.0837, -118.3527], [34.0837, -118.3301], [34.0836, -118.3009]] },
  { id: 'culver', name: 'Culver City to Westwood', density: 0.9, points: [[34.0211, -118.3965], [34.0285, -118.4108], [34.0392, -118.4277], [34.0502, -118.4387], [34.0635, -118.4455]] },
];

interface RouteGeometry {
  route: Route;
  cumulative: number[];
  length: number;
}

function geometry(route: Route): RouteGeometry {
  const cumulative = [0];
  for (let i = 1; i < route.points.length; i++) {
    const [aLat, aLng] = route.points[i - 1]!;
    const [bLat, bLng] = route.points[i]!;
    cumulative.push(cumulative[i - 1]! + haversineMeters(aLat, aLng, bLat, bLng));
  }
  return { route, cumulative, length: cumulative[cumulative.length - 1]! };
}

function pointAt(g: RouteGeometry, distance: number): [number, number] {
  const d = Math.max(0, Math.min(g.length, distance));
  let i = 1;
  while (i < g.cumulative.length - 1 && g.cumulative[i]! < d) i++;
  const start = g.cumulative[i - 1]!;
  const span = g.cumulative[i]! - start || 1;
  const t = (d - start) / span;
  const [aLat, aLng] = g.route.points[i - 1]!;
  const [bLat, bLng] = g.route.points[i]!;
  return [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t];
}

export interface VehicleSpec {
  deviceId: string;
  routeId: string;
  /** Pacific hour the shift starts, e.g. 7.5 = 7:30am. */
  shiftStart: number;
  shiftHours: number;
}

export interface FleetOptions {
  seed: number;
  vehicles: VehicleSpec[];
  /** Seconds between pings. */
  intervalSec: number;
  /** Drive only during each vehicle's shift. Off for the live demo so something always moves. */
  respectShifts?: boolean;
  /** Inject GPS jumps, poor fixes, offline stretches, retried and out-of-order uploads. */
  faults?: boolean;
  /** Pick up where another fleet's cars are (position, direction, next seq), e.g. history at 2-minute pings, then live at 15 s. */
  resume?: VehicleSnapshot[];
}

export interface VehicleSnapshot {
  deviceId: string;
  routeId: string;
  distance: number;
  direction: 1 | -1;
  seq: number;
}

export interface Batch {
  deviceId: string;
  pings: PingInput[];
}

interface VehicleState {
  spec: VehicleSpec;
  geo: RouteGeometry;
  distance: number;
  direction: 1 | -1;
  seq: number;
  stoppedFor: number;
  lastMs: number | null;
  offlineFor: number;
  buffer: PingInput[];
  lunchDay: string | null;
}

const laHourFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric' });

function laClock(ms: number): { hour: number; day: string } {
  const parts = Object.fromEntries(laHourFmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour) + Number(parts.minute) / 60, day: `${parts.year}-${parts.month}-${parts.day}` };
}

/** Busier at lunch and the evening commute, quiet at night. */
export function footTraffic(hour: number): number {
  const lunch = Math.exp(-((hour - 12.5) ** 2) / 4);
  const evening = Math.exp(-((hour - 18) ** 2) / 3);
  return 0.15 + 0.9 * lunch + 1.1 * evening + (hour > 8 && hour < 21 ? 0.35 : 0);
}

function rushHour(hour: number): boolean {
  return (hour >= 7 && hour < 9.5) || (hour >= 16 && hour < 19);
}

/**
 * A pretend fleet. Each vehicle drives back and forth along its corridor,
 * stops at lights, parks for lunch, and its device counts impressions from
 * foot traffic. Faults mimic what real devices send.
 */
export function createFleet(opts: FleetOptions) {
  const rng = createRng(opts.seed);
  const routes = new Map(LA_ROUTES.map((r) => [r.id, geometry(r)]));
  const vehicles: VehicleState[] = opts.vehicles.map((spec) => {
    const geo = routes.get(spec.routeId);
    if (!geo) throw new Error(`Unknown route ${spec.routeId}`);
    const from = opts.resume?.find((r) => r.deviceId === spec.deviceId);
    const distance = rng.range(0, geo.length);
    const direction: 1 | -1 = rng.chance(0.5) ? 1 : -1;
    return { spec, geo, distance: from?.distance ?? distance, direction: from?.direction ?? direction, seq: from?.seq ?? 0, stoppedFor: 0, lastMs: null, offlineFor: 0, buffer: [], lunchDay: null };
  });

  function onShift(v: VehicleState, hour: number) {
    if (opts.respectShifts === false) return true;
    return hour >= v.spec.shiftStart && hour < v.spec.shiftStart + v.spec.shiftHours;
  }

  function tick(v: VehicleState, ms: number): PingInput | null {
    const { hour, day } = laClock(ms);
    if (!onShift(v, hour)) {
      v.lastMs = null;
      return null;
    }
    const dt = opts.intervalSec;
    let speed = 0;
    const lunchAt = v.spec.shiftStart + v.spec.shiftHours / 2;
    if (opts.respectShifts !== false && v.lunchDay !== day && hour >= lunchAt) {
      v.lunchDay = day;
      v.stoppedFor = rng.range(30, 50) * 60;
    }
    if (v.stoppedFor > 0) {
      v.stoppedFor -= dt;
    } else {
      speed = Math.max(1.5, (rushHour(hour) ? 6 : 11) + rng.range(-3, 3));
      v.distance += v.direction * speed * dt;
      if (v.distance >= v.geo.length || v.distance <= 0) {
        v.direction = v.direction === 1 ? -1 : 1;
        v.distance = Math.max(0, Math.min(v.geo.length, v.distance));
      }
      if (rng.chance(0.08)) v.stoppedFor = rng.range(40, 150);
    }
    let [lat, lng] = pointAt(v.geo, v.distance);
    // A few metres of ordinary GPS wobble.
    lat += rng.range(-0.00004, 0.00004);
    lng += rng.range(-0.00004, 0.00004);
    let accuracyM = Math.round(rng.range(4, 15));
    if (opts.faults) {
      if (rng.chance(0.004)) lat += 0.3; // about 33 km: impossible at any ping interval
      else if (rng.chance(0.01)) accuracyM = Math.round(rng.range(70, 140));
    }
    const viewers = v.geo.route.density * footTraffic(hour) * (speed > 0 ? Math.min(1.4, 6 / speed + 0.4) : 0.35);
    const ping: PingInput = {
      seq: v.seq++,
      recordedAt: new Date(ms).toISOString(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      speedMps: Number(speed.toFixed(1)),
      accuracyM,
      impressions: rng.poisson(viewers * (dt / 60) * 9),
    };
    v.lastMs = ms;
    return ping;
  }

  let clockMs: number | null = null;

  return {
    /** Where each car is now. Pass to another fleet's `resume` to continue the same drive. */
    vehicles: (): VehicleSnapshot[] =>
      vehicles.map((v) => ({ deviceId: v.spec.deviceId, routeId: v.spec.routeId, distance: v.distance, direction: v.direction, seq: v.seq + v.buffer.length })),

    /**
     * Advances every vehicle from the last call (or `fromMs`) to `toMs` and
     * returns the uploads their devices would send, in the order they would arrive.
     */
    advance(toMs: number, fromMs?: number): Batch[] {
      const step = opts.intervalSec * 1000;
      // Continuing: start after the last tick already emitted. Fresh start: include fromMs.
      const first =
        fromMs === undefined && clockMs !== null ? Math.floor(clockMs / step) * step + step : Math.ceil((fromMs ?? toMs - step) / step) * step;
      const out: Batch[] = [];
      for (const v of vehicles) {
        const segments: PingInput[][] = [[]];
        for (let t = first; t <= toMs; t += step) {
          const p = tick(v, t);
          if (!p) continue;
          if (opts.faults && v.offlineFor <= 0 && rng.chance(0.003)) v.offlineFor = rng.range(8, 20) * 60;
          if (v.offlineFor > 0) {
            v.offlineFor -= opts.intervalSec;
            v.buffer.push(p);
            if (v.offlineFor <= 0) {
              // Back online: the app sends the newest fix first, then the backlog in a second upload.
              const backlog = v.buffer.splice(0);
              const newest = backlog.pop()!;
              segments.push([newest], backlog, []);
            }
            continue;
          }
          segments[segments.length - 1]!.push(p);
        }
        for (const segment of segments) {
          for (let i = 0; i < segment.length; i += 100) {
            const pings = segment.slice(i, i + 100);
            out.push({ deviceId: v.spec.deviceId, pings });
            if (opts.faults && rng.chance(0.01)) out.push({ deviceId: v.spec.deviceId, pings }); // retried upload
          }
        }
      }
      clockMs = toMs;
      return out;
    },
  };
}
export type Fleet = ReturnType<typeof createFleet>;
