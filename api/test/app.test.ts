import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { createService, migrate, pgliteDb, type Db } from '@mile-proof/core';
import { createApp } from '../src/app.ts';
import { expoPushSender } from '../src/push.ts';

const dir = join(__dirname, '..', '..', 'packages', 'core', 'migrations');
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));

const T0 = Date.parse('2026-12-08T18:00:00Z');
let pg: PGlite;
let db: Db;
let clock = T0;

async function setup(opts: Parameters<typeof createApp>[1] = {}) {
  const service = createService(db, { now: () => new Date(clock) });
  return { app: createApp(service, opts), service };
}

beforeEach(async () => {
  clock = T0;
  pg = new PGlite();
  db = pgliteDb(pg);
  await migrate(db, migrations);
  await db.query(`INSERT INTO brands VALUES ('b1', 'Acme')`);
  await db.query(`INSERT INTO campaigns VALUES ('c1', 'b1', 'Spring', 'Los Angeles', $1, $2, 20, 1000, 50000)`, [
    new Date(T0 - 86_400_000).toISOString(),
    new Date(T0 + 86_400_000).toISOString(),
  ]);
});
afterEach(() => pg.close());

const signup = { email: 'ana@example.com', fullName: 'Ana Diaz', phone: '310-555-0199', market: 'Los Angeles', vehicleMake: 'Kia', vehicleModel: 'Niro', vehicleYear: 2022 };

describe('HTTP API', () => {
  it('answers health checks', async () => {
    const { app } = await setup();
    await request(app).get('/healthz').expect(200, { ok: true });
  });

  it('signs a driver up and returns problem details for bad and duplicate input', async () => {
    const { app } = await setup();
    const created = await request(app).post('/v1/drivers').send(signup).expect(201);
    expect(created.body).toMatchObject({ status: 'applied', phone: '+13105550199' });

    const dupe = await request(app).post('/v1/drivers').send({ ...signup, email: 'ANA@example.com' }).expect(409);
    expect(dupe.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(dupe.body).toMatchObject({ status: 409, code: 'email_taken' });

    const bad = await request(app).post('/v1/drivers').send({ ...signup, email: 'nope' }).expect(422);
    expect(bad.body.errors).toHaveProperty('email');
  });

  it('rejects malformed JSON and unknown routes in the same shape', async () => {
    const { app } = await setup();
    const res = await request(app).post('/v1/drivers').set('content-type', 'application/json').send('{"oops"').expect(400);
    expect(res.body).toMatchObject({ code: 'entity.parse.failed' });
    await request(app).get('/v1/nothing').expect(404);
  });

  it('protects ops routes with the ops key when one is set', async () => {
    const { app } = await setup({ opsKey: 'k' });
    const d = (await request(app).post('/v1/drivers').send(signup).expect(201)).body;
    await request(app).get('/v1/drivers').expect(401);
    await request(app).post(`/v1/drivers/${d.id}/transitions`).send({ to: 'approved', actor: 'me' }).expect(401);
    const moved = await request(app).post(`/v1/drivers/${d.id}/transitions`).set('x-ops-key', 'k').send({ to: 'approved', actor: 'me' }).expect(200);
    expect(moved.body.status).toBe('approved');
    const list = await request(app).get('/v1/drivers?status=approved').set('x-ops-key', 'k').expect(200);
    expect(list.body).toHaveLength(1);
    await request(app).get('/v1/drivers?status=bogus').set('x-ops-key', 'k').expect(422);
  });

  it('takes pings only from a device with the right key, then serves the dashboard', async () => {
    const { app, service } = await setup();
    await service.createDevice('dev-1', 's3cret');
    const d = (await request(app).post('/v1/drivers').send(signup)).body;
    for (const step of [
      { to: 'approved' },
      { to: 'wrap_scheduled', wrapAt: new Date(T0 + 3_600_000).toISOString() },
      { to: 'active', deviceId: 'dev-1', campaignId: 'c1' },
    ]) {
      await request(app).post(`/v1/drivers/${d.id}/transitions`).send({ actor: 'ops', ...step }).expect(200);
    }
    const pings = Array.from({ length: 6 }, (_, i) => ({ seq: i, recordedAt: new Date(T0 + i * 30_000).toISOString(), lat: 34.05 + i * 0.001, lng: -118.25, impressions: 4 }));

    await request(app).post('/v1/devices/dev-1/pings').send({ pings }).expect(401);
    await request(app).post('/v1/devices/dev-1/pings').set('x-device-key', 'wrong').send({ pings }).expect(401);
    clock = T0 + 200_000;
    const ok = await request(app).post('/v1/devices/dev-1/pings').set('x-device-key', 's3cret').send({ pings }).expect(202);
    expect(ok.body).toMatchObject({ accepted: 6, duplicates: 0, lastSeq: 5 });

    const summary = await request(app).get('/v1/campaigns/c1/summary').expect(200);
    expect(summary.body.totals).toMatchObject({ impressions: 24, vehicles: 1, liveVehicles: 1 });
    const cells = await request(app).get('/v1/campaigns/c1/cells').expect(200);
    expect(cells.body.length).toBeGreaterThan(0);
    const tracks = await request(app).get('/v1/campaigns/c1/tracks?minutes=60').expect(200);
    expect(tracks.body[0].points).toHaveLength(6);
    const earnings = await request(app).get(`/v1/drivers/${d.id}/earnings`).expect(200);
    expect(earnings.body.totalCents).toBeGreaterThan(0);

    await request(app).get('/v1/campaigns/c1/case-study').expect(404);
    const cs = await request(app).post('/v1/campaigns/c1/case-studies').send({}).expect(201);
    expect(cs.body.version).toBe(1);
    await request(app).get('/v1/campaigns/c1/case-study').expect(200);
    await request(app).get('/v1/campaigns/nope/summary').expect(404);
    const devices = await request(app).get('/v1/devices').expect(200);
    expect(devices.body).toEqual([{ id: 'dev-1', driverId: d.id, campaignId: 'c1', lastSeenAt: new Date(T0 + 150_000).toISOString() }]);
  });

  it('registers push tokens and lists what the driver was told', async () => {
    const { app } = await setup();
    const d = (await request(app).post('/v1/drivers').send(signup)).body;
    await request(app).post(`/v1/drivers/${d.id}/push-tokens`).send({ token: 'ExponentPushToken[xyz]', platform: 'android' }).expect(201);
    await request(app).post(`/v1/drivers/${d.id}/transitions`).send({ to: 'approved', actor: 'ops' }).expect(200);
    const notes = await request(app).get(`/v1/drivers/${d.id}/notifications`).expect(200);
    expect(notes.body[0]).toMatchObject({ kind: 'approved', sentAt: null });
  });

  it('allows CORS only for listed origins', async () => {
    const { app } = await setup({ corsOrigins: ['http://localhost:5190'] });
    const ok = await request(app).options('/v1/campaigns').set('origin', 'http://localhost:5190').expect(204);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5190');
    const no = await request(app).get('/v1/campaigns').set('origin', 'https://evil.example').expect(200);
    expect(no.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('Expo push sender', () => {
  it('posts one message per token and throws on a server error so the outbox retries', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response('{}', { status: calls.length === 1 ? 200 : 503 });
    }) as unknown as typeof fetch;
    const send = expoPushSender(undefined, fake);
    await send({ driverId: 'd1', tokens: ['ExponentPushToken[a]', 'ExponentPushToken[b]'], title: 'Hi', body: 'There' });
    expect(calls[0]!.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(calls[0]!.body).toEqual([
      { to: 'ExponentPushToken[a]', title: 'Hi', body: 'There', sound: 'default', data: { driverId: 'd1' } },
      { to: 'ExponentPushToken[b]', title: 'Hi', body: 'There', sound: 'default', data: { driverId: 'd1' } },
    ]);
    await expect(send({ driverId: 'd1', tokens: ['ExponentPushToken[a]'], title: 'Hi', body: 'x' })).rejects.toThrow(/503/);
  });
});
