import posthog from 'posthog-js';

/**
 * Product analytics and feature flags. With VITE_POSTHOG_KEY set, events and
 * flags go through PostHog. Without it (local dev, the public demo) events are
 * kept in memory for the debug panel and flags use their defaults, which a
 * ?ff_<flag>=on|off query parameter can override.
 */
export const FLAGS = {
  /** Draw each car's last 30 minutes as a trail on the live map. */
  'live-trails': true,
  /** Let ops edit the case study template before generating. */
  'case-study-editor': false,
} as const;
export type Flag = keyof typeof FLAGS;

export type EventName =
  | 'dashboard_loaded'
  | 'campaign_viewed'
  | 'map_layer_toggled'
  | 'case_study_generated'
  | 'case_study_printed'
  | 'driver_transitioned'
  | 'applicant_added';

export interface LoggedEvent {
  event: EventName;
  props: Record<string, unknown>;
  at: string;
}

const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? 'https://us.i.posthog.com';
let started = false;
const log: LoggedEvent[] = [];
const listeners = new Set<() => void>();

export function initAnalytics() {
  if (!key || started) return;
  posthog.init(key, {
    api_host: host,
    person_profiles: 'identified_only',
    capture_pageview: false,
    // Brand dashboards show driver names; never record sessions.
    disable_session_recording: true,
  });
  started = true;
  posthog.onFeatureFlags(() => listeners.forEach((l) => l()));
}

export function track(event: EventName, props: Record<string, unknown> = {}) {
  log.unshift({ event, props, at: new Date().toISOString() });
  log.length = Math.min(log.length, 100);
  if (started) posthog.capture(event, props);
  listeners.forEach((l) => l());
}

export function flag(name: Flag): boolean {
  const override = new URLSearchParams(location.search).get(`ff_${name}`);
  if (override === 'on') return true;
  if (override === 'off') return false;
  if (started) {
    const v = posthog.isFeatureEnabled(name);
    if (typeof v === 'boolean') return v;
  }
  return FLAGS[name];
}

export const analyticsMode = () => (started ? 'posthog' : 'local');
export const events = () => log;
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
