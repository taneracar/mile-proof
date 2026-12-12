import type {
  CampaignListItem,
  CampaignSummary,
  CaseStudy,
  CellRow,
  Driver,
  DriverDetail,
  DriverStatus,
  Track,
  TransitionInput,
  SignupInput,
} from '@mile-proof/core';

export interface DeviceRow {
  id: string;
  driverId: string | null;
  campaignId: string | null;
  lastSeenAt: string | null;
}

export interface NotificationRow {
  kind: string;
  title: string;
  body: string;
  createdAt: string;
  sentAt: string | null;
}

/** What the dashboard needs. Implemented over HTTP (real API) and over a Web Worker (in-browser demo). */
export interface ApiClient {
  readonly source: 'api' | 'demo';
  listCampaigns(): Promise<CampaignListItem[]>;
  summary(campaignId: string): Promise<CampaignSummary>;
  cells(campaignId: string): Promise<CellRow[]>;
  tracks(campaignId: string, minutes: number): Promise<Track[]>;
  latestCaseStudy(campaignId: string): Promise<CaseStudy | null>;
  generateCaseStudy(campaignId: string, template?: string): Promise<CaseStudy>;
  listDrivers(status?: DriverStatus): Promise<Driver[]>;
  getDriver(id: string): Promise<DriverDetail>;
  notificationsFor(id: string): Promise<NotificationRow[]>;
  transition(id: string, input: TransitionInput): Promise<DriverDetail>;
  signup(input: SignupInput): Promise<Driver>;
  listDevices(): Promise<DeviceRow[]>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string[]>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function httpClient(baseUrl: string, opsKey?: string): ApiClient {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(opsKey ? { 'x-ops-key': opsKey } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data?.code ?? 'http_error', data?.title ?? res.statusText, data?.errors);
    return data as T;
  }
  const enc = encodeURIComponent;
  return {
    source: 'api',
    listCampaigns: () => call('GET', '/v1/campaigns'),
    summary: (id) => call('GET', `/v1/campaigns/${enc(id)}/summary`),
    cells: (id) => call('GET', `/v1/campaigns/${enc(id)}/cells`),
    tracks: (id, minutes) => call('GET', `/v1/campaigns/${enc(id)}/tracks?minutes=${minutes}`),
    latestCaseStudy: (id) =>
      call<CaseStudy>('GET', `/v1/campaigns/${enc(id)}/case-study`).catch((e) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }),
    generateCaseStudy: (id, template) => call('POST', `/v1/campaigns/${enc(id)}/case-studies`, { template }),
    listDrivers: (status) => call('GET', `/v1/drivers${status ? `?status=${status}` : ''}`),
    getDriver: (id) => call('GET', `/v1/drivers/${enc(id)}`),
    notificationsFor: (id) => call('GET', `/v1/drivers/${enc(id)}/notifications`),
    transition: (id, input) => call('POST', `/v1/drivers/${enc(id)}/transitions`, input),
    signup: (input) => call('POST', '/v1/drivers', input),
    listDevices: () => call('GET', '/v1/devices'),
  };
}
