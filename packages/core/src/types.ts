import type { CaseStudyStats } from './caseStudy.ts';
import type { QualityReason, RejectReason } from './ingest.ts';
import type { DriverStatus } from './onboarding.ts';

export interface Driver {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  market: string;
  vehicle: { make: string; model: string; year: number };
  status: DriverStatus;
  wrapAt: string | null;
  createdAt: string;
  deviceId: string | null;
  campaignId: string | null;
}

export interface DriverDetail extends Driver {
  events: { from: DriverStatus | null; to: DriverStatus; actor: string; note: string | null; at: string }[];
}

export interface Earnings {
  driverId: string;
  totalCents: number;
  todayCents: number;
  miles: number;
  todayMiles: number;
  byCampaign: { campaignId: string; name: string; miles: number; cents: number }[];
}

export interface IngestResult {
  accepted: number;
  duplicates: number;
  rejected: { seq: number; reason: RejectReason }[];
  meters: number;
  lastSeq: number | null;
  quality: Partial<Record<QualityReason, number>>;
}

export interface CampaignListItem {
  id: string;
  name: string;
  brand: string;
  market: string;
  startsAt: string;
  endsAt: string;
  impressionGoal: number;
  impressions: number;
  vehicles: number;
  state: 'upcoming' | 'live' | 'ended';
}

export interface CampaignSummary {
  campaign: {
    id: string;
    name: string;
    brand: string;
    market: string;
    startsAt: string;
    endsAt: string;
    impressionGoal: number;
    budgetCents: number;
    rateCentsPerMile: number;
  };
  totals: {
    impressions: number;
    movingImpressions: number;
    parkedImpressions: number;
    miles: number;
    pings: number;
    vehicles: number;
    liveVehicles: number;
  };
  hourly: { hour: string; impressions: number; miles: number }[];
  /** Impressions by hour of day, Pacific time, index 0 = midnight. */
  hourOfDay: number[];
  bestHour: number | null;
  bestDay: string | null;
  vehicles: {
    deviceId: string;
    driverName: string | null;
    vehicle: string | null;
    miles: number;
    impressions: number;
    lastSeenAt: string | null;
    live: boolean;
  }[];
  quality: Record<string, number>;
}

export interface CellRow {
  lat: number;
  lng: number;
  impressions: number;
}

export interface Track {
  deviceId: string;
  /** [lng, lat] pairs, oldest first. */
  points: [number, number][];
}

export interface CaseStudy {
  campaignId: string;
  version: number;
  generatedAt: string;
  stats: CaseStudyStats;
  markdown: string;
}
