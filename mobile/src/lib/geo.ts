export const METERS_PER_MILE = 1609.344;

export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Fix {
  lat: number;
  lng: number;
  atMs: number;
  accuracyM?: number | null;
}

/**
 * Running distance for the shift screen, with the same rules the server uses
 * (skip poor fixes, GPS jumps over ~100 mph and gaps over 10 minutes), so the
 * number a driver sees matches what they are paid for.
 */
export function addFix(state: { last: Fix | null; meters: number }, fix: Fix): { last: Fix | null; meters: number } {
  if ((fix.accuracyM ?? 0) > 50) return state;
  const prev = state.last;
  if (!prev) return { last: fix, meters: state.meters };
  const dt = (fix.atMs - prev.atMs) / 1000;
  if (dt <= 0) return state;
  if (dt > 600) return { last: fix, meters: state.meters };
  const d = haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
  if (d / dt > 45) return state;
  return { last: fix, meters: state.meters + d };
}
