import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { track as trackEvent } from '../analytics.ts';
import { colorFor, type MapProps } from './MapView.tsx';

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const LA: [number, number] = [-118.36, 34.055];

function cellsGeoJson(cells: MapProps['cells']): FeatureCollection {
  return { type: 'FeatureCollection', features: cells.map((c) => ({ type: 'Feature', properties: { w: c.impressions }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } })) };
}

function tracksGeoJson(tracks: MapProps['tracks']): { lines: FeatureCollection; heads: FeatureCollection } {
  return {
    lines: { type: 'FeatureCollection', features: tracks.filter((t) => t.points.length > 1).map((t) => ({ type: 'Feature', properties: { color: colorFor(t.deviceId) }, geometry: { type: 'LineString', coordinates: t.points } })) },
    heads: { type: 'FeatureCollection', features: tracks.map((t) => ({ type: 'Feature', properties: { color: colorFor(t.deviceId), id: t.deviceId }, geometry: { type: 'Point', coordinates: t.points[t.points.length - 1]! } })) },
  };
}

export function MapLibreMap({ cells, tracks }: MapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [layers, setLayers] = useState({ heat: true, trails: true });

  useEffect(() => {
    if (!box.current) return;
    const m = new maplibregl.Map({ container: box.current, style: STYLE, center: LA, zoom: 10.4, attributionControl: { compact: true }, cooperativeGestures: true });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('error', (e) => {
      if (!m.isStyleLoaded() && String(e.error?.message ?? '').includes('style')) setFailed(true);
    });
    m.on('load', () => {
      m.addSource('cells', { type: 'geojson', data: cellsGeoJson([]) });
      m.addSource('trails', { type: 'geojson', data: tracksGeoJson([]).lines });
      m.addSource('heads', { type: 'geojson', data: tracksGeoJson([]).heads });
      m.addLayer({
        id: 'heat',
        type: 'heatmap',
        source: 'cells',
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'w'], 0, 0, 2000, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 13, 1.6],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 10, 13, 34],
          'heatmap-opacity': 0.78,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(212,255,58,0)', 0.2, 'rgba(212,255,58,0.65)', 0.5, '#ffb000', 0.8, '#ff5a1f', 1, '#c2185b'],
        },
      });
      m.addLayer({ id: 'trails', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.85 } });
      m.addLayer({ id: 'heads', type: 'circle', source: 'heads', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      setLoaded(true);
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!loaded || !map.current) return;
    (map.current.getSource('cells') as GeoJSONSource).setData(cellsGeoJson(cells));
  }, [cells, loaded]);

  useEffect(() => {
    if (!loaded || !map.current) return;
    const g = tracksGeoJson(tracks);
    (map.current.getSource('trails') as GeoJSONSource).setData(g.lines);
    (map.current.getSource('heads') as GeoJSONSource).setData(g.heads);
  }, [tracks, loaded]);

  useEffect(() => {
    if (!loaded || !map.current) return;
    map.current.setLayoutProperty('heat', 'visibility', layers.heat ? 'visible' : 'none');
    map.current.setLayoutProperty('trails', 'visibility', layers.trails ? 'visible' : 'none');
    map.current.setLayoutProperty('heads', 'visibility', layers.trails ? 'visible' : 'none');
  }, [layers, loaded]);

  const toggle = (k: keyof typeof layers) => {
    setLayers((l) => ({ ...l, [k]: !l[k] }));
    trackEvent('map_layer_toggled', { layer: k, on: !layers[k] });
  };

  return (
    <div className="relative">
      <div ref={box} className="h-[420px] overflow-hidden rounded-xl bg-[#e9e7e0]" aria-label="Map of impressions and vehicle trails" role="region" data-testid="map" data-loaded={loaded} />
      {failed && <p className="absolute inset-x-4 top-4 rounded-lg bg-white/95 p-3 text-sm text-muted shadow">Map tiles could not load (offline?). The numbers above are still live.</p>}
      <fieldset className="absolute bottom-3 left-3 flex gap-1 rounded-full bg-white/95 p-1 text-xs shadow">
        <legend className="sr-only">Map layers</legend>
        {(['heat', 'trails'] as const).map((k) => (
          <label key={k} className={`cursor-pointer rounded-full px-2.5 py-1 font-medium ${layers[k] ? 'bg-ink text-white' : 'text-muted'}`}>
            <input type="checkbox" className="sr-only" checked={layers[k]} onChange={() => toggle(k)} />
            {k === 'heat' ? 'Heat' : 'Live trails'}
          </label>
        ))}
      </fieldset>
    </div>
  );
}
