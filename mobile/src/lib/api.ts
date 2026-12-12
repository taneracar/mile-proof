import { UploadError, type QueuedPing, type UploadResult } from './queue';

/** iOS simulators reach the Mac at localhost; Android emulators need 10.0.2.2. Set EXPO_PUBLIC_API_URL for a phone. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4317';

export type DriverStatus = 'applied' | 'approved' | 'rejected' | 'wrap_scheduled' | 'active' | 'offboarded';

export interface Driver {
  id: string;
  fullName: string;
  status: DriverStatus;
  wrapAt: string | null;
  deviceId: string | null;
  campaignId: string | null;
  vehicle: { make: string; model: string; year: number };
  events: { to: DriverStatus; at: string }[];
}

export interface Earnings {
  totalCents: number;
  todayCents: number;
  miles: number;
  todayMiles: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError("Can't reach Mile Proof. Check your connection.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.title ?? `Request failed (${res.status})`, res.status, data?.errors ?? {});
  return data as T;
}

export const api = {
  signup: (input: Record<string, unknown>) => call<Driver>('POST', '/v1/drivers', input),
  driver: (id: string) => call<Driver>('GET', `/v1/drivers/${id}`),
  earnings: (id: string) => call<Earnings>('GET', `/v1/drivers/${id}/earnings`),
  registerPushToken: (id: string, token: string, platform: 'ios' | 'android') => call('POST', `/v1/drivers/${id}/push-tokens`, { token, platform }),
  async uploadPings(deviceId: string, deviceKey: string, pings: QueuedPing[]): Promise<UploadResult> {
    try {
      return await call<UploadResult>('POST', `/v1/devices/${deviceId}/pings`, { pings }, { 'x-device-key': deviceKey });
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      // 401/404/422 will not fix themselves; 0 (offline), 429 and 5xx are worth retrying.
      throw new UploadError((e as Error).message, status >= 400 && status < 500 && status !== 429 && status !== 408);
    }
  },
};
