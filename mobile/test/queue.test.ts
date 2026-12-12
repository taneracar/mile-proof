import { PingQueue, UploadError, type KV, type QueuedPing } from '../src/lib/queue';

class MemoryKV implements KV {
  data = new Map<string, string>();
  async getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  async setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const fix = (i: number) => ({ recordedAt: new Date(1_700_000_000_000 + i * 15_000).toISOString(), lat: 34 + i / 1000, lng: -118, speedMps: 5, accuracyM: 8, impressions: 0 });

describe('PingQueue', () => {
  it('numbers fixes, persists them before upload, and sends oldest first in batches', async () => {
    const kv = new MemoryKV();
    const sent: number[][] = [];
    const q = new PingQueue(kv, async (p) => (sent.push(p.map((x) => x.seq)), { accepted: p.length, duplicates: 0, rejected: [] }), { batchSize: 2 });
    await q.enqueue([fix(0), fix(1), fix(2)]);
    expect(JSON.parse(kv.data.get('ping-queue-v1')!).pings).toHaveLength(3);
    const status = await q.flush();
    expect(sent).toEqual([[0, 1], [2]]);
    expect(status.pending).toBe(0);
  });

  it('survives a restart: a new queue picks up unsent pings and keeps counting seqs', async () => {
    const kv = new MemoryKV();
    const offline = new PingQueue(kv, async () => {
      throw new Error('Network request failed');
    });
    await offline.enqueue([fix(0), fix(1)]);
    await offline.flush();
    const sent: QueuedPing[] = [];
    const later = new PingQueue(kv, async (p) => (sent.push(...p), { accepted: p.length, duplicates: 0, rejected: [] }));
    await later.enqueue([fix(2)]);
    await later.flush();
    expect(sent.map((p) => p.seq)).toEqual([0, 1, 2]);
  });

  it('backs off after a failure and does not retry before the wait is over', async () => {
    let now = 0;
    let calls = 0;
    const q = new PingQueue(new MemoryKV(), async () => {
      calls++;
      throw new Error('offline');
    }, { now: () => now, random: () => 0.5 });
    await q.enqueue([fix(0)]);
    const s1 = await q.flush();
    expect(s1.nextRetryAt).toBe(2000);
    expect(s1.lastError).toBe('offline');
    await q.flush();
    expect(calls).toBe(1);
    now = 2001;
    const s2 = await q.flush();
    expect(calls).toBe(2);
    expect(s2.nextRetryAt).toBe(2001 + 4000);
    expect(q.backoffMs(20)).toBe(300_000);
  });

  it('drops a batch the server will never accept and moves on', async () => {
    let first = true;
    const q = new PingQueue(new MemoryKV(), async (p) => {
      if (first) {
        first = false;
        throw new UploadError('Unknown device or wrong key', true);
      }
      return { accepted: p.length, duplicates: 0, rejected: [] };
    }, { batchSize: 1 });
    await q.enqueue([fix(0), fix(1)]);
    const s = await q.flush();
    // The next batch went through, so the error clears; the drop stays counted.
    expect(s).toMatchObject({ pending: 0, dropped: 1, lastError: null });
  });

  it('keeps the newest pings when storage is full', async () => {
    const q = new PingQueue(new MemoryKV(), async () => {
      throw new Error('offline');
    }, { maxPending: 3 });
    await q.enqueue([0, 1, 2, 3, 4].map(fix));
    const s = await q.getStatus();
    expect(s).toMatchObject({ pending: 3, dropped: 2 });
  });

  it('shares one upload run between concurrent flushes', async () => {
    let calls = 0;
    const q = new PingQueue(new MemoryKV(), async (p) => (calls++, await new Promise((r) => setTimeout(r, 5)), { accepted: p.length, duplicates: 0, rejected: [] }));
    await q.enqueue([fix(0)]);
    await Promise.all([q.flush(), q.flush(), q.flush()]);
    expect(calls).toBe(1);
  });
});
