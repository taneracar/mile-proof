import { z } from 'zod';
import type { Db, Queryable } from './db.ts';
import { chunk, valuesList } from './db.ts';
import { cellCenter, METERS_PER_MILE, nearestNeighborhood } from './geo.ts';
import { pingBatchSchema, planIngest, type QualityReason, type TrackState } from './ingest.ts';
import { caseStudyValues, DEFAULT_TEMPLATE, renderTemplate, TemplateError, type CaseStudyStats } from './caseStudy.ts';
import { findTransition, signupSchema, type DriverStatus } from './onboarding.ts';
import type {
  CampaignListItem,
  CampaignSummary,
  CaseStudy,
  CellRow,
  Driver,
  DriverDetail,
  Earnings,
  IngestResult,
  Track,
} from './types.ts';

export class ServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ServiceOptions {
  now?: () => Date;
  newId?: () => string;
}

const LIVE_WINDOW_MS = 5 * 60_000;
const LA = 'America/Los_Angeles';

const iso = (v: unknown): string => new Date(v as string).toISOString();
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v));

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time compare for two hex strings of equal length. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new ServiceError(422, 'invalid_input', 'Some fields need fixing', z.flattenError(r.error).fieldErrors);
  }
  return r.data;
}

const transitionSchema = z.object({
  to: z.enum(['approved', 'rejected', 'wrap_scheduled', 'active', 'offboarded']),
  actor: z.string().trim().min(1).max(80),
  /** The status the caller saw. Stops two people acting on a stale screen. */
  expectedStatus: z.enum(['applied', 'approved', 'rejected', 'wrap_scheduled', 'active', 'offboarded']).optional(),
  note: z.string().trim().max(500).optional(),
  wrapAt: z.iso.datetime({ offset: true }).optional(),
  deviceId: z.string().trim().min(1).optional(),
  campaignId: z.string().trim().min(1).optional(),
});
export type TransitionInput = z.input<typeof transitionSchema>;

const pushTokenSchema = z.object({
  token: z.string().regex(/^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/, 'Not an Expo push token'),
  platform: z.enum(['ios', 'android']),
});

interface DriverRow {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  market: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_year: number;
  status: DriverStatus;
  wrap_at: unknown;
  created_at: unknown;
  device_id: string | null;
  campaign_id: string | null;
}

const DRIVER_SELECT = `SELECT d.*, v.id AS device_id, v.campaign_id
  FROM drivers d LEFT JOIN devices v ON v.driver_id = d.id`;

function toDriver(r: DriverRow): Driver {
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    phone: r.phone,
    market: r.market,
    vehicle: { make: r.vehicle_make, model: r.vehicle_model, year: Number(r.vehicle_year) },
    status: r.status,
    wrapAt: isoOrNull(r.wrap_at),
    createdAt: iso(r.created_at),
    deviceId: r.device_id,
    campaignId: r.campaign_id,
  };
}

export function createService(db: Db, opts: ServiceOptions = {}) {
  const now = opts.now ?? (() => new Date());
  const newId = opts.newId ?? (() => crypto.randomUUID());

  async function driverById(q: Queryable, id: string, lock = false): Promise<DriverRow> {
    const sql = lock ? 'SELECT d.*, NULL AS device_id, NULL AS campaign_id FROM drivers d WHERE d.id = $1 FOR UPDATE' : `${DRIVER_SELECT} WHERE d.id = $1`;
    const { rows } = await q.query<DriverRow>(sql, [id]);
    if (!rows[0]) throw new ServiceError(404, 'not_found', 'No driver with that id');
    return rows[0];
  }

  async function campaignRow(q: Queryable, id: string) {
    const { rows } = await q.query<{
      id: string; name: string; brand: string; market: string; starts_at: unknown; ends_at: unknown;
      rate_cents_per_mile: number; impression_goal: number; budget_cents: number;
    }>(
      `SELECT c.*, b.name AS brand FROM campaigns c JOIN brands b ON b.id = c.brand_id WHERE c.id = $1`,
      [id],
    );
    if (!rows[0]) throw new ServiceError(404, 'not_found', 'No campaign with that id');
    return rows[0];
  }

  const api = {
    // ---------------------------------------------------------------- drivers

    async signup(input: unknown): Promise<Driver> {
      const s = parse(signupSchema(now()), input);
      const id = newId();
      return db.transaction(async (tx) => {
        const dupe = await tx.query('SELECT 1 FROM drivers WHERE lower(email) = lower($1)', [s.email]);
        if (dupe.rows.length) throw new ServiceError(409, 'email_taken', 'That email already has an application');
        await tx.query(
          `INSERT INTO drivers (id, email, full_name, phone, market, vehicle_make, vehicle_model, vehicle_year, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
          [id, s.email, s.fullName, s.phone, s.market, s.vehicleMake, s.vehicleModel, s.vehicleYear, now()],
        );
        await tx.query(
          `INSERT INTO driver_events (driver_id, from_status, to_status, actor, at) VALUES ($1, NULL, 'applied', 'driver', $2)`,
          [id, now()],
        );
        return toDriver(await driverById(tx, id));
      });
    },

    async listDrivers(status?: DriverStatus): Promise<Driver[]> {
      const { rows } = status
        ? await db.query<DriverRow>(`${DRIVER_SELECT} WHERE d.status = $1 ORDER BY d.created_at`, [status])
        : await db.query<DriverRow>(`${DRIVER_SELECT} ORDER BY d.created_at`);
      return rows.map(toDriver);
    },

    async getDriver(id: string): Promise<DriverDetail> {
      const driver = toDriver(await driverById(db, id));
      const { rows } = await db.query<{ from_status: string | null; to_status: string; actor: string; note: string | null; at: unknown }>(
        'SELECT from_status, to_status, actor, note, at FROM driver_events WHERE driver_id = $1 ORDER BY id',
        [id],
      );
      return {
        ...driver,
        events: rows.map((e) => ({ from: e.from_status as DriverStatus | null, to: e.to_status as DriverStatus, actor: e.actor, note: e.note, at: iso(e.at) })),
      };
    },

    /** Moves a driver one step through onboarding and queues the push that tells them. */
    async transition(id: string, input: unknown): Promise<DriverDetail> {
      const t = parse(transitionSchema, input);
      await db.transaction(async (tx) => {
        const d = await driverById(tx, id, true);
        if (t.expectedStatus && t.expectedStatus !== d.status) {
          throw new ServiceError(409, 'stale_status', `Driver is ${d.status} now, not ${t.expectedStatus}. Refresh and try again.`);
        }
        const rule = findTransition(d.status, t.to);
        if (!rule) throw new ServiceError(409, 'not_allowed', `Can't go from ${d.status} to ${t.to}`);
        const missing = rule.needs.filter((k) => !t[k]);
        if (missing.length) {
          throw new ServiceError(422, 'invalid_input', `This step needs: ${missing.join(', ')}`, Object.fromEntries(missing.map((k) => [k, ['Required']])));
        }

        let campaignName: string | undefined;
        if (t.to === 'wrap_scheduled' && Date.parse(t.wrapAt!) < now().getTime()) {
          throw new ServiceError(422, 'invalid_input', 'Wrap time is in the past', { wrapAt: ['Pick a future time'] });
        }
        if (t.to === 'active') {
          const c = await campaignRow(tx, t.campaignId!);
          if (Date.parse(iso(c.ends_at)) <= now().getTime()) throw new ServiceError(409, 'campaign_ended', 'That campaign has ended');
          campaignName = `${c.brand} ${c.name}`;
          const dev = await tx.query<{ driver_id: string | null }>('SELECT driver_id FROM devices WHERE id = $1 FOR UPDATE', [t.deviceId]);
          if (!dev.rows[0]) throw new ServiceError(404, 'not_found', 'No device with that id');
          if (dev.rows[0].driver_id && dev.rows[0].driver_id !== id) throw new ServiceError(409, 'device_taken', 'That device is in another car');
          await tx.query('UPDATE devices SET driver_id = $1, campaign_id = $2 WHERE id = $3', [id, t.campaignId, t.deviceId]);
        }
        if (t.to === 'offboarded') {
          await tx.query('UPDATE devices SET driver_id = NULL, campaign_id = NULL WHERE driver_id = $1', [id]);
        }

        await tx.query('UPDATE drivers SET status = $1, wrap_at = COALESCE($2, wrap_at), updated_at = $3 WHERE id = $4', [
          t.to,
          t.wrapAt ?? null,
          now(),
          id,
        ]);
        await tx.query('INSERT INTO driver_events (driver_id, from_status, to_status, actor, note, at) VALUES ($1,$2,$3,$4,$5,$6)', [
          id,
          d.status,
          t.to,
          t.actor,
          t.note ?? null,
          now(),
        ]);
        if (rule.notify) {
          await tx.query('INSERT INTO notifications (driver_id, kind, title, body, created_at) VALUES ($1,$2,$3,$4,$5)', [
            id,
            rule.notify.kind,
            rule.notify.title,
            rule.notify.body({ wrapAt: t.wrapAt, campaignName }),
            now(),
          ]);
        }
      });
      return api.getDriver(id);
    },

    async registerPushToken(driverId: string, input: unknown): Promise<{ ok: true }> {
      const p = parse(pushTokenSchema, input);
      await driverById(db, driverId);
      // A phone that changes hands moves its token to the new driver.
      await db.query(
        `INSERT INTO push_tokens (token, driver_id, platform) VALUES ($1,$2,$3)
         ON CONFLICT (token) DO UPDATE SET driver_id = EXCLUDED.driver_id, platform = EXCLUDED.platform`,
        [p.token, driverId, p.platform],
      );
      return { ok: true };
    },

    /** Hands queued notifications to a sender (Expo push in production) and marks them sent. */
    async drainNotifications(send: (n: { driverId: string; tokens: string[]; title: string; body: string }) => Promise<void>, limit = 50) {
      const { rows } = await db.query<{ id: number; driver_id: string; title: string; body: string; tokens: string[] | null }>(
        `SELECT n.id::int AS id, n.driver_id, n.title, n.body,
                (SELECT array_agg(token) FROM push_tokens t WHERE t.driver_id = n.driver_id) AS tokens
           FROM notifications n WHERE n.sent_at IS NULL ORDER BY n.id LIMIT $1`,
        [limit],
      );
      let sent = 0;
      for (const n of rows) {
        if (n.tokens?.length) await send({ driverId: n.driver_id, tokens: n.tokens, title: n.title, body: n.body });
        await db.query('UPDATE notifications SET sent_at = $1 WHERE id = $2', [now(), n.id]);
        sent++;
      }
      return { sent };
    },

    async notificationsFor(driverId: string) {
      const { rows } = await db.query<{ kind: string; title: string; body: string; created_at: unknown; sent_at: unknown }>(
        'SELECT kind, title, body, created_at, sent_at FROM notifications WHERE driver_id = $1 ORDER BY id DESC',
        [driverId],
      );
      return rows.map((r) => ({ kind: r.kind, title: r.title, body: r.body, createdAt: iso(r.created_at), sentAt: isoOrNull(r.sent_at) }));
    },

    async earnings(driverId: string): Promise<Earnings> {
      const d = toDriver(await driverById(db, driverId));
      if (!d.deviceId) return { driverId, totalCents: 0, todayCents: 0, miles: 0, todayMiles: 0, byCampaign: [] };
      const todayLa = new Intl.DateTimeFormat('en-CA', { timeZone: LA }).format(now());
      const { rows } = await db.query<{ campaign_id: string; name: string; rate: number; meters: number; today_meters: number }>(
        `SELECT h.campaign_id, c.name, c.rate_cents_per_mile AS rate,
                sum(h.meters)::float8 AS meters,
                coalesce(sum(h.meters) FILTER (WHERE (h.hour AT TIME ZONE '${LA}')::date = $2::date), 0)::float8 AS today_meters
           FROM campaign_hourly h JOIN campaigns c ON c.id = h.campaign_id
          WHERE h.device_id = $1 GROUP BY h.campaign_id, c.name, c.rate_cents_per_mile ORDER BY c.name`,
        [d.deviceId, todayLa],
      );
      const byCampaign = rows.map((r) => {
        const miles = r.meters / METERS_PER_MILE;
        return { campaignId: r.campaign_id, name: r.name, miles, cents: Math.round(miles * r.rate), todayMiles: r.today_meters / METERS_PER_MILE, todayCents: Math.round((r.today_meters / METERS_PER_MILE) * r.rate) };
      });
      const sum = (f: (x: (typeof byCampaign)[number]) => number) => byCampaign.reduce((a, x) => a + f(x), 0);
      return { driverId, totalCents: sum((x) => x.cents), todayCents: sum((x) => x.todayCents), miles: sum((x) => x.miles), todayMiles: sum((x) => x.todayMiles), byCampaign: byCampaign.map(({ campaignId, name, miles, cents }) => ({ campaignId, name, miles, cents })) };
    },

    // ---------------------------------------------------------------- devices

    async createDevice(id: string, secret: string): Promise<void> {
      await db.query('INSERT INTO devices (id, secret_hash) VALUES ($1, $2)', [id, await sha256Hex(secret)]);
    },

    async listDevices(): Promise<{ id: string; driverId: string | null; campaignId: string | null; lastSeenAt: string | null }[]> {
      const { rows } = await db.query<{ id: string; driver_id: string | null; campaign_id: string | null; last_at: unknown }>(
        'SELECT id, driver_id, campaign_id, last_at FROM devices ORDER BY id',
      );
      return rows.map((r) => ({ id: r.id, driverId: r.driver_id, campaignId: r.campaign_id, lastSeenAt: isoOrNull(r.last_at) }));
    },

    async verifyDevice(id: string, secret: string | undefined): Promise<boolean> {
      if (!secret) return false;
      const { rows } = await db.query<{ secret_hash: string }>('SELECT secret_hash FROM devices WHERE id = $1', [id]);
      // Hash even when the device is unknown so timing does not reveal which ids exist.
      const hash = await sha256Hex(secret);
      return rows[0] ? sameHex(hash, rows[0].secret_hash) : false;
    },

    /**
     * Stores a batch of pings and folds it into the campaign rollups in one
     * transaction. The device row is locked, so two uploads from one device
     * apply one after the other and the track never forks.
     */
    async ingest(deviceId: string, body: unknown): Promise<IngestResult> {
      const { pings } = parse(pingBatchSchema, body);
      return db.transaction(async (tx) => {
        const { rows } = await tx.query<{
          campaign_id: string | null; last_seq: number | null; last_at: unknown; last_lat: number | null; last_lng: number | null;
          starts_at: unknown; ends_at: unknown;
        }>(
          `SELECT v.campaign_id, v.last_seq::float8 AS last_seq, v.last_at, v.last_lat, v.last_lng, c.starts_at, c.ends_at
             FROM devices v LEFT JOIN campaigns c ON c.id = v.campaign_id WHERE v.id = $1 FOR UPDATE OF v`,
          [deviceId],
        );
        const dev = rows[0];
        if (!dev) throw new ServiceError(404, 'not_found', 'Unknown device');

        const seqs = pings.map((p) => p.seq);
        const existing = await tx.query<{ seq: number }>('SELECT seq::float8 AS seq FROM pings WHERE device_id = $1 AND seq = ANY($2::bigint[])', [deviceId, seqs]);
        const state: TrackState | null =
          dev.last_seq == null ? null : { seq: Number(dev.last_seq), atMs: Date.parse(iso(dev.last_at)), lat: dev.last_lat!, lng: dev.last_lng! };
        const campaign = dev.campaign_id ? { id: dev.campaign_id, startsAtMs: Date.parse(iso(dev.starts_at)), endsAtMs: Date.parse(iso(dev.ends_at)) } : null;

        const plan = planIngest({ pings, existingSeqs: new Set(existing.rows.map((r) => Number(r.seq))), state, campaign, nowMs: now().getTime() });

        for (const part of chunk(plan.store, 400)) {
          const v = valuesList(part.map((p) => [deviceId, p.seq, p.recordedAt, p.lat, p.lng, p.speedMps ?? null, p.accuracyM ?? null, p.impressions]));
          await tx.query(`INSERT INTO pings (device_id, seq, recorded_at, lat, lng, speed_mps, accuracy_m, impressions) VALUES ${v.sql}`, v.params);
        }
        if (campaign) {
          const hourly = [...plan.hourly.values()];
          for (const part of chunk(hourly, 400)) {
            const v = valuesList(part.map((h) => [campaign.id, deviceId, new Date(h.hourMs).toISOString(), h.meters, h.movingImpressions, h.parkedImpressions, h.pings]));
            await tx.query(
              `INSERT INTO campaign_hourly (campaign_id, device_id, hour, meters, moving_impressions, parked_impressions, pings) VALUES ${v.sql}
               ON CONFLICT (campaign_id, hour, device_id) DO UPDATE SET
                 meters = campaign_hourly.meters + EXCLUDED.meters,
                 moving_impressions = campaign_hourly.moving_impressions + EXCLUDED.moving_impressions,
                 parked_impressions = campaign_hourly.parked_impressions + EXCLUDED.parked_impressions,
                 pings = campaign_hourly.pings + EXCLUDED.pings`,
              v.params,
            );
          }
          for (const part of chunk([...plan.cells.values()], 400)) {
            const v = valuesList(part.map((c) => [campaign.id, c.cellLat, c.cellLng, c.impressions, c.pings]));
            await tx.query(
              `INSERT INTO campaign_cells (campaign_id, cell_lat, cell_lng, impressions, pings) VALUES ${v.sql}
               ON CONFLICT (campaign_id, cell_lat, cell_lng) DO UPDATE SET
                 impressions = campaign_cells.impressions + EXCLUDED.impressions, pings = campaign_cells.pings + EXCLUDED.pings`,
              v.params,
            );
          }
          if (plan.quality.size) {
            const v = valuesList([...plan.quality].map(([reason, count]) => [campaign.id, reason, count]));
            await tx.query(
              `INSERT INTO campaign_quality (campaign_id, reason, count) VALUES ${v.sql}
               ON CONFLICT (campaign_id, reason) DO UPDATE SET count = campaign_quality.count + EXCLUDED.count`,
              v.params,
            );
          }
        }
        if (plan.state && (!state || plan.state.seq !== state.seq)) {
          await tx.query('UPDATE devices SET last_seq = $1, last_at = $2, last_lat = $3, last_lng = $4 WHERE id = $5', [
            plan.state.seq,
            new Date(plan.state.atMs).toISOString(),
            plan.state.lat,
            plan.state.lng,
            deviceId,
          ]);
        }
        return {
          accepted: plan.store.length,
          duplicates: plan.duplicates.length,
          rejected: plan.rejected,
          meters: plan.meters,
          lastSeq: plan.state?.seq ?? null,
          quality: Object.fromEntries(plan.quality) as Partial<Record<QualityReason, number>>,
        };
      });
    },

    // -------------------------------------------------------------- campaigns

    async listCampaigns(): Promise<CampaignListItem[]> {
      const { rows } = await db.query<{
        id: string; name: string; brand: string; market: string; starts_at: unknown; ends_at: unknown; impression_goal: number; impressions: number; vehicles: number;
      }>(
        `SELECT c.id, c.name, b.name AS brand, c.market, c.starts_at, c.ends_at, c.impression_goal,
                coalesce((SELECT sum(moving_impressions + parked_impressions) FROM campaign_hourly h WHERE h.campaign_id = c.id), 0)::float8 AS impressions,
                (SELECT count(*) FROM devices v WHERE v.campaign_id = c.id)::int AS vehicles
           FROM campaigns c JOIN brands b ON b.id = c.brand_id ORDER BY c.ends_at DESC`,
      );
      const t = now().getTime();
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        brand: r.brand,
        market: r.market,
        startsAt: iso(r.starts_at),
        endsAt: iso(r.ends_at),
        impressionGoal: Number(r.impression_goal),
        impressions: Number(r.impressions),
        vehicles: Number(r.vehicles),
        state: Date.parse(iso(r.starts_at)) > t ? 'upcoming' : Date.parse(iso(r.ends_at)) <= t ? 'ended' : 'live',
      }));
    },

    async summary(campaignId: string): Promise<CampaignSummary> {
      const c = await campaignRow(db, campaignId);
      const hourly = await db.query<{ hour_ms: number; meters: number; moving: number; parked: number; pings: number }>(
        `SELECT (extract(epoch FROM hour) * 1000)::float8 AS hour_ms, sum(meters)::float8 AS meters,
                sum(moving_impressions)::float8 AS moving, sum(parked_impressions)::float8 AS parked, sum(pings)::float8 AS pings
           FROM campaign_hourly WHERE campaign_id = $1 GROUP BY hour ORDER BY hour`,
        [campaignId],
      );
      const vehicles = await db.query<{
        device_id: string; full_name: string | null; make: string | null; model: string | null; meters: number; impressions: number; last_at: unknown; assigned: boolean;
      }>(
        `SELECT h.device_id, d.full_name, d.vehicle_make AS make, d.vehicle_model AS model,
                sum(h.meters)::float8 AS meters, sum(h.moving_impressions + h.parked_impressions)::float8 AS impressions,
                v.last_at, (v.campaign_id = $1) AS assigned
           FROM campaign_hourly h JOIN devices v ON v.id = h.device_id LEFT JOIN drivers d ON d.id = v.driver_id
          WHERE h.campaign_id = $1
          GROUP BY h.device_id, d.full_name, d.vehicle_make, d.vehicle_model, v.last_at, v.campaign_id
          ORDER BY impressions DESC`,
        [campaignId],
      );
      const quality = await db.query<{ reason: string; count: number }>('SELECT reason, count::float8 AS count FROM campaign_quality WHERE campaign_id = $1', [campaignId]);

      const t = now().getTime();
      const hourOfDay = Array.from({ length: 24 }, () => 0);
      const byDay = new Map<string, number>();
      const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: LA, hour: 'numeric', hourCycle: 'h23' });
      const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: LA, weekday: 'long', month: 'short', day: 'numeric' });
      let moving = 0, parked = 0, meters = 0, pings = 0;
      for (const h of hourly.rows) {
        const imp = Number(h.moving) + Number(h.parked);
        moving += Number(h.moving);
        parked += Number(h.parked);
        meters += Number(h.meters);
        pings += Number(h.pings);
        const d = new Date(Number(h.hour_ms));
        hourOfDay[Number(hourFmt.format(d)) % 24]! += imp;
        const day = dayFmt.format(d);
        byDay.set(day, (byDay.get(day) ?? 0) + imp);
      }
      const impressions = moving + parked;
      const bestHourValue = Math.max(...hourOfDay);
      const bestDay = [...byDay].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

      return {
        campaign: {
          id: c.id,
          name: c.name,
          brand: c.brand,
          market: c.market,
          startsAt: iso(c.starts_at),
          endsAt: iso(c.ends_at),
          impressionGoal: Number(c.impression_goal),
          budgetCents: Number(c.budget_cents),
          rateCentsPerMile: Number(c.rate_cents_per_mile),
        },
        totals: {
          impressions,
          movingImpressions: moving,
          parkedImpressions: parked,
          miles: meters / METERS_PER_MILE,
          pings,
          vehicles: vehicles.rows.length,
          liveVehicles: vehicles.rows.filter((v) => v.assigned && v.last_at && t - Date.parse(iso(v.last_at)) < LIVE_WINDOW_MS).length,
        },
        hourly: hourly.rows.map((h) => ({ hour: new Date(Number(h.hour_ms)).toISOString(), impressions: Number(h.moving) + Number(h.parked), miles: Number(h.meters) / METERS_PER_MILE })),
        hourOfDay,
        bestHour: bestHourValue > 0 ? hourOfDay.indexOf(bestHourValue) : null,
        bestDay,
        vehicles: vehicles.rows.map((v) => ({
          deviceId: v.device_id,
          driverName: v.full_name,
          vehicle: v.make ? `${v.make} ${v.model}` : null,
          miles: Number(v.meters) / METERS_PER_MILE,
          impressions: Number(v.impressions),
          lastSeenAt: isoOrNull(v.last_at),
          live: Boolean(v.assigned && v.last_at && t - Date.parse(iso(v.last_at)) < LIVE_WINDOW_MS),
        })),
        quality: Object.fromEntries(quality.rows.map((q) => [q.reason, Number(q.count)])),
      };
    },

    async cells(campaignId: string): Promise<CellRow[]> {
      await campaignRow(db, campaignId);
      const { rows } = await db.query<{ cell_lat: number; cell_lng: number; impressions: number }>(
        'SELECT cell_lat, cell_lng, impressions::float8 AS impressions FROM campaign_cells WHERE campaign_id = $1 AND impressions > 0',
        [campaignId],
      );
      return rows.map((r) => ({ ...cellCenter(Number(r.cell_lat), Number(r.cell_lng)), impressions: Number(r.impressions) }));
    },

    /** Recent path per vehicle for the live map. Reads raw pings through pings_device_time_idx. */
    async tracks(campaignId: string, sinceMinutes = 30): Promise<Track[]> {
      await campaignRow(db, campaignId);
      const since = new Date(now().getTime() - sinceMinutes * 60_000).toISOString();
      const { rows } = await db.query<{ device_id: string; lat: number; lng: number; recorded_at: unknown }>(
        `SELECT p.device_id, p.lat, p.lng, p.recorded_at
           FROM devices v JOIN LATERAL (
             SELECT device_id, lat, lng, recorded_at, seq FROM pings
              WHERE device_id = v.id AND recorded_at >= $2
              ORDER BY recorded_at DESC LIMIT 240
           ) p ON true
          WHERE v.campaign_id = $1
          ORDER BY p.device_id, p.recorded_at`,
        [campaignId, since],
      );
      const byDevice = new Map<string, Track>();
      for (const r of rows) {
        const t = byDevice.get(r.device_id) ?? { deviceId: r.device_id, points: [] };
        t.points.push([r.lng, r.lat]);
        byDevice.set(r.device_id, t);
      }
      return [...byDevice.values()];
    },

    // ----------------------------------------------------------- case studies

    async generateCaseStudy(campaignId: string, template: string = DEFAULT_TEMPLATE): Promise<CaseStudy> {
      const s = await api.summary(campaignId);
      const cells = await api.cells(campaignId);
      const areas = new Map<string, number>();
      for (const cell of cells) {
        const name = nearestNeighborhood(cell.lat, cell.lng);
        if (name) areas.set(name, (areas.get(name) ?? 0) + cell.impressions);
      }
      const dropped = Object.entries(s.quality)
        .filter(([k]) => k !== 'late_ping' && k !== 'signal_gap' && k !== 'outside_campaign')
        .reduce((a, [, v]) => a + v, 0);
      const stats: CaseStudyStats = {
        brand: s.campaign.brand,
        campaign: s.campaign.name,
        market: s.campaign.market,
        startsAt: s.campaign.startsAt,
        endsAt: s.campaign.endsAt,
        impressions: s.totals.impressions,
        movingImpressions: s.totals.movingImpressions,
        parkedImpressions: s.totals.parkedImpressions,
        impressionGoal: s.campaign.impressionGoal,
        miles: s.totals.miles,
        vehicles: s.totals.vehicles,
        budgetCents: s.campaign.budgetCents,
        topAreas: [...areas].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, impressions]) => ({ name, impressions })),
        bestHour: s.bestHour,
        bestDay: s.bestDay,
        droppedPings: dropped,
      };
      let markdown: string;
      try {
        markdown = renderTemplate(template, caseStudyValues(stats));
      } catch (e) {
        if (e instanceof TemplateError) throw new ServiceError(422, 'bad_template', e.message);
        throw e;
      }
      return db.transaction(async (tx) => {
        const { rows } = await tx.query<{ version: number; generated_at: unknown }>(
          `INSERT INTO case_studies (campaign_id, version, stats, markdown, generated_at)
           VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM case_studies WHERE campaign_id = $1), $2, $3, $4)
           RETURNING version, generated_at`,
          [campaignId, JSON.stringify(stats), markdown, now()],
        );
        return { campaignId, version: Number(rows[0]!.version), generatedAt: iso(rows[0]!.generated_at), stats, markdown };
      });
    },

    async latestCaseStudy(campaignId: string): Promise<CaseStudy | null> {
      const { rows } = await db.query<{ version: number; generated_at: unknown; stats: unknown; markdown: string }>(
        'SELECT version, generated_at, stats, markdown FROM case_studies WHERE campaign_id = $1 ORDER BY version DESC LIMIT 1',
        [campaignId],
      );
      const r = rows[0];
      if (!r) return null;
      const stats = (typeof r.stats === 'string' ? JSON.parse(r.stats) : r.stats) as CaseStudyStats;
      return { campaignId, version: Number(r.version), generatedAt: iso(r.generated_at), stats, markdown: r.markdown };
    },
  };
  return api;
}

export type Service = ReturnType<typeof createService>;
