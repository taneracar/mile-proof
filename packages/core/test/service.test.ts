import { createService, ServiceError, sha256Hex, type Db, type PingInput } from '../src/index.ts';
import { freshDb, iso, T0 } from './helpers.ts';

let db: Db;
let close: () => Promise<void>;
let clock = T0;
const svc = () => createService(db, { now: () => new Date(clock) });

const signup = {
  email: 'Maya.Reyes@Example.com',
  fullName: 'Maya Reyes',
  phone: '(310) 555-0101',
  market: 'Los Angeles',
  vehicleMake: 'Toyota',
  vehicleModel: 'Prius',
  vehicleYear: 2021,
};

async function seedCampaign() {
  await db.query(`INSERT INTO brands VALUES ('b1', 'Acme')`);
  await db.query(
    `INSERT INTO campaigns VALUES ('c1', 'b1', 'Spring', 'Los Angeles', $1, $2, 20, 1000, 50000)`,
    [iso(T0 - 86_400_000), iso(T0 + 86_400_000)],
  );
  await svc().createDevice('dev-1', 'secret-1');
}

async function activeDriver() {
  const s = svc();
  const d = await s.signup(signup);
  await s.transition(d.id, { to: 'approved', actor: 'ops' });
  await s.transition(d.id, { to: 'wrap_scheduled', actor: 'ops', wrapAt: iso(clock + 3_600_000) });
  await s.transition(d.id, { to: 'active', actor: 'ops', deviceId: 'dev-1', campaignId: 'c1' });
  return d;
}

function track(n: number, startSeq = 0, startSec = 0): PingInput[] {
  return Array.from({ length: n }, (_, i) => ({
    seq: startSeq + i,
    recordedAt: iso(T0 + (startSec + i * 30) * 1000),
    lat: 34.05 + (startSeq + i) * 0.001,
    lng: -118.25,
    speedMps: 4,
    impressions: 3,
  }));
}

beforeEach(async () => {
  clock = T0;
  ({ db, close } = await freshDb());
  await seedCampaign();
});
afterEach(() => close());

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ServiceError);
  expect(e).toMatchObject({ status, code });
}

describe('signup', () => {
  it('normalises the phone and records the first onboarding event', async () => {
    const d = await svc().signup(signup);
    expect(d).toMatchObject({ status: 'applied', phone: '+13105550101', market: 'Los Angeles', deviceId: null });
    const detail = await svc().getDriver(d.id);
    expect(detail.events).toEqual([{ from: null, to: 'applied', actor: 'driver', note: null, at: iso(T0) }]);
  });

  it('allows one application per email whatever the casing', async () => {
    await svc().signup(signup);
    await expectError(svc().signup({ ...signup, email: 'maya.reyes@example.COM' }), 409, 'email_taken');
  });

  it('returns field errors for bad input', async () => {
    const e = await svc().signup({ ...signup, phone: '123', vehicleYear: 2001, market: 'Paris' }).catch((x: ServiceError) => x);
    expect(e).toMatchObject({ status: 422, code: 'invalid_input' });
    expect(Object.keys((e as ServiceError).details as object).sort()).toEqual(['market', 'phone', 'vehicleYear']);
  });
});

describe('onboarding transitions', () => {
  it('walks a driver to active, assigns the device and queues a push for each step', async () => {
    const d = await activeDriver();
    const detail = await svc().getDriver(d.id);
    expect(detail).toMatchObject({ status: 'active', deviceId: 'dev-1', campaignId: 'c1' });
    expect(detail.events.map((e) => e.to)).toEqual(['applied', 'approved', 'wrap_scheduled', 'active']);
    const notes = await svc().notificationsFor(d.id);
    expect(notes.map((n) => n.kind)).toEqual(['active', 'wrap_scheduled', 'approved']);
    expect(notes[0]!.body).toBe("You're driving for Acme Spring. Start a shift to earn.");
    expect(notes[1]!.body).toMatch(/^Your wrap is booked for Tue, Dec 8, 11:00/);
  });

  it('refuses to skip a step', async () => {
    const d = await svc().signup(signup);
    await expectError(svc().transition(d.id, { to: 'active', actor: 'ops', deviceId: 'dev-1', campaignId: 'c1' }), 409, 'not_allowed');
  });

  it('refuses a stale screen', async () => {
    const d = await svc().signup(signup);
    await svc().transition(d.id, { to: 'approved', actor: 'ops-a', expectedStatus: 'applied' });
    await expectError(svc().transition(d.id, { to: 'rejected', actor: 'ops-b', note: 'dupe', expectedStatus: 'applied' }), 409, 'stale_status');
  });

  it('asks for what a step needs', async () => {
    const d = await svc().signup(signup);
    await svc().transition(d.id, { to: 'approved', actor: 'ops' });
    await expectError(svc().transition(d.id, { to: 'wrap_scheduled', actor: 'ops' }), 422, 'invalid_input');
    await expectError(svc().transition(d.id, { to: 'wrap_scheduled', actor: 'ops', wrapAt: iso(T0 - 1000) }), 422, 'invalid_input');
  });

  it('will not put one device in two cars', async () => {
    await activeDriver();
    const s = svc();
    const other = await s.signup({ ...signup, email: 'sam@example.com' });
    await s.transition(other.id, { to: 'approved', actor: 'ops' });
    await s.transition(other.id, { to: 'wrap_scheduled', actor: 'ops', wrapAt: iso(T0 + 1000) });
    await expectError(s.transition(other.id, { to: 'active', actor: 'ops', deviceId: 'dev-1', campaignId: 'c1' }), 409, 'device_taken');
    const after = await s.getDriver(other.id);
    expect(after.status).toBe('wrap_scheduled');
  });

  it('frees the device on offboarding', async () => {
    const d = await activeDriver();
    await svc().transition(d.id, { to: 'offboarded', actor: 'ops', note: 'moved away' });
    const { rows } = await db.query('SELECT driver_id, campaign_id FROM devices WHERE id = $1', ['dev-1']);
    expect(rows[0]).toEqual({ driver_id: null, campaign_id: null });
  });
});

describe('push tokens and the outbox', () => {
  it('sends queued notifications to every token once', async () => {
    const d = await activeDriver();
    await svc().registerPushToken(d.id, { token: 'ExponentPushToken[abc123]', platform: 'ios' });
    const sent: { tokens: string[]; title: string }[] = [];
    const r1 = await svc().drainNotifications(async (n) => void sent.push(n));
    const r2 = await svc().drainNotifications(async (n) => void sent.push(n));
    expect(r1.sent).toBe(3);
    expect(r2.sent).toBe(0);
    expect(sent.map((s) => s.title)).toEqual(["You're approved", 'Wrap booked', "You're live"]);
    expect(sent[0]!.tokens).toEqual(['ExponentPushToken[abc123]']);
  });

  it('rejects something that is not an Expo token', async () => {
    const d = await svc().signup(signup);
    await expectError(svc().registerPushToken(d.id, { token: 'hello', platform: 'ios' }), 422, 'invalid_input');
  });
});

describe('ingest', () => {
  it('stores pings, builds rollups and pays the driver by the mile', async () => {
    const d = await activeDriver();
    clock = T0 + 300_000;
    const r = await svc().ingest('dev-1', { pings: track(10) });
    expect(r).toMatchObject({ accepted: 10, duplicates: 0, lastSeq: 9 });
    const s = await svc().summary('c1');
    expect(s.totals.impressions).toBe(30);
    expect(s.totals.miles).toBeCloseTo(r.meters / 1609.344, 6);
    expect(s.totals.liveVehicles).toBe(1);
    expect(s.vehicles[0]).toMatchObject({ deviceId: 'dev-1', driverName: 'Maya Reyes', vehicle: 'Toyota Prius', live: true });
    const e = await svc().earnings(d.id);
    expect(e.totalCents).toBe(Math.round((r.meters / 1609.344) * 20));
    expect(e.todayMiles).toBeCloseTo(e.miles, 6);
  });

  it('gives the same totals when an upload is retried', async () => {
    await activeDriver();
    clock = T0 + 600_000;
    const batch = { pings: track(10) };
    await svc().ingest('dev-1', batch);
    const before = await svc().summary('c1');
    const again = await svc().ingest('dev-1', batch);
    expect(again).toMatchObject({ accepted: 0, duplicates: 10 });
    const after = await svc().summary('c1');
    expect(after.totals).toEqual(before.totals);
    expect(after.quality.duplicate_upload).toBe(10);
  });

  it('continues a track across batches without losing the segment between them', async () => {
    await activeDriver();
    clock = T0 + 900_000;
    const one = await svc().ingest('dev-1', { pings: track(20) });
    const { db: db2, close: close2 } = await freshDb();
    const other = createService(db2, { now: () => new Date(clock) });
    await db2.query(`INSERT INTO brands VALUES ('b1', 'Acme')`);
    await db2.query(`INSERT INTO campaigns VALUES ('c1', 'b1', 'Spring', 'Los Angeles', $1, $2, 20, 1000, 50000)`, [iso(T0 - 86_400_000), iso(T0 + 86_400_000)]);
    await other.createDevice('dev-1', 'x');
    await db2.query(`UPDATE devices SET campaign_id = 'c1'`);
    const all = track(20);
    let split = 0;
    for (const part of [all.slice(0, 7), all.slice(7, 13), all.slice(13)]) split += (await other.ingest('dev-1', { pings: part })).meters;
    expect(split).toBeCloseTo(one.meters, 6);
    await close2();
  });

  it('serialises concurrent uploads from one device', async () => {
    await activeDriver();
    clock = T0 + 900_000;
    const all = track(20);
    await Promise.all([svc().ingest('dev-1', { pings: all.slice(0, 10) }), svc().ingest('dev-1', { pings: all.slice(10) })]);
    const { rows } = await db.query<{ last_seq: number }>('SELECT last_seq::int AS last_seq FROM devices');
    expect(rows[0]!.last_seq).toBe(19);
  });

  it('rejects a malformed batch with field errors', async () => {
    await expectError(svc().ingest('dev-1', { pings: [] }), 422, 'invalid_input');
    await expectError(svc().ingest('nope', { pings: track(1) }), 404, 'not_found');
  });

  it('checks device secrets without revealing which devices exist', async () => {
    expect(await svc().verifyDevice('dev-1', 'secret-1')).toBe(true);
    expect(await svc().verifyDevice('dev-1', 'wrong')).toBe(false);
    expect(await svc().verifyDevice('dev-9', 'secret-1')).toBe(false);
    expect(await svc().verifyDevice('dev-1', undefined)).toBe(false);
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('returns recent tracks per vehicle for the map', async () => {
    await activeDriver();
    clock = T0 + 600_000;
    await svc().ingest('dev-1', { pings: track(10) });
    const tracks = await svc().tracks('c1', 30);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.points).toHaveLength(10);
    expect(tracks[0]!.points[0]).toEqual([-118.25, 34.05]);
    expect(await svc().tracks('c1', 1)).toEqual([]);
  });
});

describe('case studies', () => {
  it('freezes a numbered snapshot and fills the template', async () => {
    await activeDriver();
    clock = T0 + 600_000;
    await svc().ingest('dev-1', { pings: track(10) });
    const cs = await svc().generateCaseStudy('c1');
    expect(cs.version).toBe(1);
    expect(cs.markdown).toContain('# Acme: Spring');
    expect(cs.markdown).toContain('**30 verified impressions**');
    expect(cs.markdown).toContain('1. **Downtown LA**');
    expect(cs.markdown).not.toMatch(/\{\{/);
    await svc().ingest('dev-1', { pings: track(5, 10, 300) });
    const v2 = await svc().generateCaseStudy('c1');
    expect(v2.version).toBe(2);
    const latest = await svc().latestCaseStudy('c1');
    expect(latest?.version).toBe(2);
    expect(latest?.stats.impressions).toBe(45);
  });

  it('refuses a template with an unknown field', async () => {
    await expectError(svc().generateCaseStudy('c1', 'Hello {{nope}}'), 422, 'bad_template');
  });
});
