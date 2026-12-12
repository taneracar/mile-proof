import { lazy, Suspense } from 'react';
import type { CellRow, Track } from '@mile-proof/core';
import { MapLibreMap } from './MapLibreMap.tsx';

const GoogleMapView = lazy(() => import('./GoogleMapView.tsx'));
const googleKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

export interface MapProps {
  cells: CellRow[];
  tracks: Track[];
}

/** Google Maps when a key is configured, otherwise MapLibre with free OpenFreeMap tiles. */
export function MapView(props: MapProps) {
  if (googleKey) {
    return (
      <Suspense fallback={<div className="h-[420px] rounded-xl bg-line/40" />}>
        <GoogleMapView apiKey={googleKey} {...props} />
      </Suspense>
    );
  }
  return <MapLibreMap {...props} />;
}

export const TRAIL_COLORS = ['#141414', '#ff5a1f', '#2f6df6', '#5f7a00', '#a33ea1', '#0f8a8a', '#b8860b', '#6b4f3a'];

export function colorFor(deviceId: string): string {
  let h = 0;
  for (const c of deviceId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TRAIL_COLORS[h % TRAIL_COLORS.length]!;
}
