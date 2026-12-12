const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

export const fmt = {
  int: (n: number) => int.format(n),
  compact: (n: number) => compact.format(n),
  usd: (cents: number) => usd.format(cents / 100),
  pct: (r: number) => pct.format(r),
  date: (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }).format(new Date(iso)),
  dateTime: (iso: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)),
  ago(iso: string | null, now = Date.now()) {
    if (!iso) return 'never';
    const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    return `${Math.round(s / 86400)}d ago`;
  },
};

export const QUALITY_LABELS: Record<string, { label: string; help: string; dropped: boolean }> = {
  gps_jump: { label: 'GPS jumps', help: 'Fixes that would mean driving faster than 100 mph. Not counted as distance or on the map.', dropped: true },
  low_accuracy: { label: 'Poor GPS fixes', help: 'Accuracy worse than 50 m. Not counted as distance.', dropped: true },
  duplicate_upload: { label: 'Retried uploads', help: 'The same ping sent twice after a dropped connection. Counted once.', dropped: true },
  bad_coordinates: { label: 'Bad coordinates', help: 'Impossible or empty positions. Rejected.', dropped: true },
  future_timestamp: { label: 'Clock ahead', help: 'Timestamps in the future. Rejected.', dropped: true },
  too_old: { label: 'Too old', help: 'Pings older than 7 days. Rejected.', dropped: true },
  implausible_impressions: { label: 'Implausible counts', help: 'More impressions in one ping than the camera can see. Rejected.', dropped: true },
  clock_skew: { label: 'Clock went backwards', help: 'Device clock jumped back. Not counted as distance.', dropped: true },
  late_ping: { label: 'Late pings', help: 'Sent after newer ones (offline backlog). Impressions counted, distance not.', dropped: false },
  signal_gap: { label: 'Signal gaps', help: 'More than 10 minutes without a ping. The track restarts instead of drawing a straight line.', dropped: false },
  outside_campaign: { label: 'Outside the flight', help: 'Pings before the start or after the end. Not billed.', dropped: false },
};
