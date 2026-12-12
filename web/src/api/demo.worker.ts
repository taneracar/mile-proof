/// <reference lib="webworker" />
/**
 * The whole backend, in the browser: real PostgreSQL (PGlite, wasm) with the
 * same migrations, the same service code and the same seed as the API server.
 * Runs in a worker so ingest never blocks the map.
 */
import { PGlite } from '@electric-sql/pglite';
import { createFleet, createService, migrate, pgliteDb, seedDemo, ServiceError, type Service } from '@mile-proof/core';

const files = import.meta.glob('../../../packages/core/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const migrations = Object.entries(files).map(([path, sql]) => ({ name: path.split('/').pop()!, sql }));

export type WorkerRequest = { id: number; method: string; args: unknown[] };
export type WorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: { status: number; code: string; message: string; details?: unknown } }
  | { id: -1; event: 'progress'; done: number; total: number }
  | { id: -1; event: 'ready'; pings: number; ms: number }
  | { id: -1; event: 'tick'; accepted: number };

const post = (m: WorkerResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

const ready: Promise<Service> = (async () => {
  const started = performance.now();
  const pg = new PGlite();
  const db = pgliteDb(pg);
  await migrate(db, migrations);
  const seeded = await seedDemo(db, {
    // History ends 20 minutes ago; the live loop fills the gap at 15 s pings so the map opens with trails.
    nowMs: Date.now() - 20 * 60_000,
    intervalSec: 120,
    onProgress: (done, total) => post({ id: -1, event: 'progress', done, total }),
  });
  const service = createService(db);

  // Live: the same cars keep driving from where the history left them, now
  // pinging every 15 s on the real clock.
  const live = createFleet({
    seed: 42,
    intervalSec: 15,
    respectShifts: false,
    vehicles: seeded.liveFleet.vehicles().map((v) => ({ deviceId: v.deviceId, routeId: v.routeId, shiftStart: 0, shiftHours: 24 })),
    resume: seeded.liveFleet.vehicles(),
  });
  live.advance(seeded.nowMs, seeded.nowMs); // sync the clock; that tick repeats the last seeded fix, so drop it
  const step = async () => {
    let accepted = 0;
    for (const b of live.advance(Date.now())) accepted += (await service.ingest(b.deviceId, { pings: b.pings })).accepted;
    if (accepted) post({ id: -1, event: 'tick', accepted });
  };
  await step();
  setInterval(() => void step(), 3000);

  post({ id: -1, event: 'ready', pings: seeded.pings, ms: Math.round(performance.now() - started) });
  return service;
})();

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, method, args } = e.data;
  try {
    const service = await ready;
    const fn = (service as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
    if (typeof fn !== 'function') throw new ServiceError(404, 'not_found', `No method ${method}`);
    post({ id, ok: true, value: await fn(...args) });
  } catch (err) {
    const se = err instanceof ServiceError ? err : null;
    post({ id, ok: false, error: { status: se?.status ?? 500, code: se?.code ?? 'internal', message: (err as Error).message, details: se?.details } });
  }
};
