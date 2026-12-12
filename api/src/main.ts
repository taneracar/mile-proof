import { createFleet, createService, migrate, seedDemo, type Fleet } from '@mile-proof/core';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { loadMigrations } from './migrations.ts';
import { expoPushSender, logSender } from './push.ts';

const env = process.env;
const port = Number(env.PORT ?? 4317);

const { db, kind, close } = await openDb(env);
const result = await migrate(db, loadMigrations());
console.log(`[db] ${kind}: applied ${result.applied.length}, already had ${result.skipped.length}`);

const service = createService(db);

let fleet: Fleet | null = null;
let seedNow = Date.now();
if (env.SEED_DEMO === '1') {
  const existing = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM campaigns');
  if (existing.rows[0]!.n === 0) {
    const started = Date.now();
    const seeded = await seedDemo(db, { nowMs: Date.now() - 20 * 60_000, intervalSec: 120 });
    fleet = seeded.liveFleet;
    seedNow = seeded.nowMs;
    console.log(`[seed] ${seeded.pings} pings in ${((Date.now() - started) / 1000).toFixed(1)} s; device keys are demo-secret-<id>`);
  }
}

// Keep the live campaign's cars moving: the same cars continue from where the
// seeded history left them, pinging every 15 s on the real clock.
if (env.SIMULATE === '1' && fleet) {
  const history = fleet;
  const live = createFleet({
    seed: 42,
    intervalSec: 15,
    respectShifts: false,
    vehicles: history.vehicles().map((v) => ({ deviceId: v.deviceId, routeId: v.routeId, shiftStart: 0, shiftHours: 24 })),
    resume: history.vehicles(),
  });
  live.advance(seedNow, seedNow); // sync the clock; that tick repeats the last seeded fix, so drop it
  setInterval(async () => {
    for (const b of live.advance(Date.now())) {
      await service.ingest(b.deviceId, { pings: b.pings }).catch((e: Error) => console.warn('[sim]', b.deviceId, e.message));
    }
  }, 3000).unref();
}

// Outbox worker: push queued driver notifications.
const sender = env.EXPO_PUSH === '1' ? expoPushSender(env.EXPO_ACCESS_TOKEN) : logSender;
setInterval(() => {
  service.drainNotifications(sender).catch((e) => console.warn('[push]', (e as Error).message));
}, 5000).unref();

const app = createApp(service, {
  corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5190').split(',').map((s) => s.trim()).filter(Boolean),
  opsKey: env.OPS_API_KEY,
});
const server = app.listen(port, () => console.log(`[api] http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void close().then(() => process.exit(0)));
  });
}
