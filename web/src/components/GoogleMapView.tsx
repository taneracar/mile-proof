import { useEffect } from 'react';
import { APIProvider, Map, useMap } from '@vis.gl/react-google-maps';
import { colorFor, type MapProps } from './MapView.tsx';

/**
 * Google Maps version of the map, used when VITE_GOOGLE_MAPS_API_KEY is set.
 * Google retired its heatmap layer, so coverage is drawn as circles sized by impressions.
 */
export default function GoogleMapView({ apiKey, cells, tracks }: MapProps & { apiKey: string }) {
  return (
    <APIProvider apiKey={apiKey}>
      <div className="h-[420px] overflow-hidden rounded-xl" data-testid="map">
        <Map defaultCenter={{ lat: 34.055, lng: -118.36 }} defaultZoom={11} gestureHandling="cooperative" disableDefaultUI zoomControl clickableIcons={false}>
          <Overlays cells={cells} tracks={tracks} />
        </Map>
      </div>
    </APIProvider>
  );
}

function Overlays({ cells, tracks }: MapProps) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const max = Math.max(1, ...cells.map((c) => c.impressions));
    const shapes: { setMap(m: google.maps.Map | null): void }[] = [];
    for (const c of cells) {
      shapes.push(new google.maps.Circle({ map, center: { lat: c.lat, lng: c.lng }, radius: 120 + 260 * Math.sqrt(c.impressions / max), strokeWeight: 0, fillColor: '#ff5a1f', fillOpacity: 0.12 + 0.45 * (c.impressions / max), clickable: false }));
    }
    for (const t of tracks) {
      const path = t.points.map(([lng, lat]) => ({ lat, lng }));
      shapes.push(new google.maps.Polyline({ map, path, strokeColor: colorFor(t.deviceId), strokeWeight: 3, strokeOpacity: 0.85, clickable: false }));
      const head = path[path.length - 1];
      if (head) shapes.push(new google.maps.Circle({ map, center: head, radius: 60, strokeColor: '#fff', strokeWeight: 2, fillColor: colorFor(t.deviceId), fillOpacity: 1, clickable: false }));
    }
    return () => shapes.forEach((s) => s.setMap(null));
  }, [map, cells, tracks]);
  return null;
}
