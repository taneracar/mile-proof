import { ApiError, type ApiClient } from './client.ts';
import type { WorkerRequest, WorkerResponse } from './demo.worker.ts';

export interface DemoEvents {
  onProgress?: (done: number, total: number) => void;
  onReady?: (info: { pings: number; ms: number }) => void;
  onTick?: () => void;
}

/** ApiClient over postMessage to the in-browser backend. */
export function demoClient(events: DemoEvents = {}): ApiClient {
  const worker = new Worker(new URL('./demo.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  let nextId = 1;

  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const m = e.data;
    if ('event' in m) {
      if (m.event === 'progress') events.onProgress?.(m.done, m.total);
      else if (m.event === 'ready') events.onReady?.({ pings: m.pings, ms: m.ms });
      else events.onTick?.();
      return;
    }
    if (!('ok' in m)) return;
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.value);
    else p.reject(new ApiError(m.error.status, m.error.code, m.error.message, m.error.details as Record<string, string[]> | undefined));
  };

  const call =
    <T,>(method: string) =>
    (...args: unknown[]) =>
      new Promise<T>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        worker.postMessage({ id, method, args } satisfies WorkerRequest);
      });

  return {
    source: 'demo',
    listCampaigns: call('listCampaigns'),
    summary: call('summary'),
    cells: call('cells'),
    tracks: call('tracks'),
    latestCaseStudy: call('latestCaseStudy'),
    generateCaseStudy: call('generateCaseStudy'),
    listDrivers: call('listDrivers'),
    getDriver: call('getDriver'),
    notificationsFor: call('notificationsFor'),
    transition: call('transition'),
    signup: call('signup'),
    listDevices: call('listDevices'),
  } as ApiClient;
}
