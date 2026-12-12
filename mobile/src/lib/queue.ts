/** Key-value storage the queue persists to (AsyncStorage in the app, a Map in tests). */
export interface KV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface QueuedPing {
  seq: number;
  recordedAt: string;
  lat: number;
  lng: number;
  speedMps: number | null;
  accuracyM: number | null;
  impressions: number;
}

export interface UploadResult {
  accepted: number;
  duplicates: number;
  rejected: { seq: number; reason: string }[];
}

export class UploadError extends Error {
  constructor(
    message: string,
    /** True for 4xx answers that will never succeed if retried as-is. */
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

export interface QueueStatus {
  pending: number;
  dropped: number;
  lastUploadAt: number | null;
  nextRetryAt: number | null;
  lastError: string | null;
}

interface Persisted {
  nextSeq: number;
  pings: QueuedPing[];
  dropped: number;
}

/**
 * Offline-first upload queue for location pings. Every fix gets the next seq
 * and is written to storage before any network call, so a crash or dead zone
 * loses nothing. Uploads go oldest first in batches; the server's
 * (device, seq) key makes a retried batch harmless.
 */
export class PingQueue {
  private state: Persisted | null = null;
  private status: QueueStatus = { pending: 0, dropped: 0, lastUploadAt: null, nextRetryAt: null, lastError: null };
  private failures = 0;
  private flushing: Promise<QueueStatus> | null = null;

  constructor(
    private readonly kv: KV,
    private readonly upload: (pings: QueuedPing[]) => Promise<UploadResult>,
    private readonly opts: { key?: string; batchSize?: number; maxPending?: number; now?: () => number; random?: () => number } = {},
  ) {}

  private get key() {
    return this.opts.key ?? 'ping-queue-v1';
  }
  private now() {
    return (this.opts.now ?? Date.now)();
  }

  private async load(): Promise<Persisted> {
    if (!this.state) {
      const raw = await this.kv.getItem(this.key);
      this.state = raw ? (JSON.parse(raw) as Persisted) : { nextSeq: 0, pings: [], dropped: 0 };
      this.status.pending = this.state.pings.length;
      this.status.dropped = this.state.dropped;
    }
    return this.state;
  }

  private async save() {
    await this.kv.setItem(this.key, JSON.stringify(this.state));
    this.status.pending = this.state!.pings.length;
    this.status.dropped = this.state!.dropped;
  }

  async enqueue(fixes: Omit<QueuedPing, 'seq'>[]): Promise<void> {
    const s = await this.load();
    for (const f of fixes) s.pings.push({ ...f, seq: s.nextSeq++ });
    const max = this.opts.maxPending ?? 5000;
    if (s.pings.length > max) {
      // Out of room after a very long dead zone: keep the newest, count the rest.
      s.dropped += s.pings.length - max;
      s.pings.splice(0, s.pings.length - max);
    }
    await this.save();
  }

  /** Backoff after n consecutive failures: 2 s, 4 s, ... capped at 5 min, with jitter. */
  backoffMs(n: number): number {
    const base = Math.min(300_000, 2000 * 2 ** (n - 1));
    return Math.round(base * (0.75 + 0.5 * (this.opts.random ?? Math.random)()));
  }

  /** Uploads until the queue is empty or an upload fails. Concurrent calls share one run. */
  flush(): Promise<QueueStatus> {
    this.flushing ??= this.run().finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async run(): Promise<QueueStatus> {
    const s = await this.load();
    if (this.status.nextRetryAt && this.now() < this.status.nextRetryAt) return this.getStatus();
    while (s.pings.length) {
      const batch = s.pings.slice(0, this.opts.batchSize ?? 100);
      try {
        await this.upload(batch);
        s.pings.splice(0, batch.length);
        this.failures = 0;
        this.status = { ...this.status, lastUploadAt: this.now(), nextRetryAt: null, lastError: null };
        await this.save();
      } catch (e) {
        if (e instanceof UploadError && e.permanent) {
          // The server will never take this batch; keep the queue moving.
          s.dropped += batch.length;
          s.pings.splice(0, batch.length);
          this.status.lastError = e.message;
          await this.save();
          continue;
        }
        this.failures++;
        this.status.lastError = (e as Error).message;
        this.status.nextRetryAt = this.now() + this.backoffMs(this.failures);
        break;
      }
    }
    return this.getStatus();
  }

  async getStatus(): Promise<QueueStatus> {
    await this.load();
    return { ...this.status };
  }
}
