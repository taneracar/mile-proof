const EARTH_RADIUS_M = 6_371_008.8;
export const METERS_PER_MILE = 1609.344;
/** Grid size for the coverage map: 0.005 degrees, about 550 m north-south. */
export const CELL_DEG = 0.005;

export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = Math.PI / 180;
  const dLat = (bLat - aLat) * toRad;
  const dLng = (bLng - aLng) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function cellOf(lat: number, lng: number): { cellLat: number; cellLng: number } {
  return { cellLat: Math.floor(lat / CELL_DEG), cellLng: Math.floor(lng / CELL_DEG) };
}

export function cellCenter(cellLat: number, cellLng: number): { lat: number; lng: number } {
  return { lat: (cellLat + 0.5) * CELL_DEG, lng: (cellLng + 0.5) * CELL_DEG };
}

export interface Neighborhood {
  name: string;
  lat: number;
  lng: number;
}

/** Rough centroids, enough to name where a campaign was seen. */
export const LA_NEIGHBORHOODS: Neighborhood[] = [
  { name: 'Santa Monica', lat: 34.0195, lng: -118.4912 },
  { name: 'Venice', lat: 33.985, lng: -118.4695 },
  { name: 'Westwood', lat: 34.0635, lng: -118.4455 },
  { name: 'Beverly Hills', lat: 34.0736, lng: -118.4004 },
  { name: 'Culver City', lat: 34.0211, lng: -118.3965 },
  { name: 'West Hollywood', lat: 34.09, lng: -118.3617 },
  { name: 'Mid-Wilshire', lat: 34.0625, lng: -118.345 },
  { name: 'Hollywood', lat: 34.0983, lng: -118.3267 },
  { name: 'Koreatown', lat: 34.0618, lng: -118.3005 },
  { name: 'Silver Lake', lat: 34.0869, lng: -118.2702 },
  { name: 'Echo Park', lat: 34.0782, lng: -118.2606 },
  { name: 'Downtown LA', lat: 34.0478, lng: -118.2494 },
  { name: 'Arts District', lat: 34.0403, lng: -118.2324 },
];

/** Nearest named area within maxMeters, or null when the point is far from all of them. */
export function nearestNeighborhood(lat: number, lng: number, maxMeters = 3000): string | null {
  let best: { name: string; d: number } | null = null;
  for (const n of LA_NEIGHBORHOODS) {
    const d = haversineMeters(lat, lng, n.lat, n.lng);
    if (d <= maxMeters && (!best || d < best.d)) best = { name: n.name, d };
  }
  return best?.name ?? null;
}

export function hourStart(ms: number): number {
  return Math.floor(ms / 3_600_000) * 3_600_000;
}
