// Fayz Map Engine V1 — light and dark MapLibre styles for the "fayz-v1" tile schema (scripts/maps/fayz-schema.yml).
// Project artwork (MIT-licensed with the app); no third-party style is copied. Major roads use the brand yellow
// #FFCC29; labels keep strong contrast with a halo. Fonts: Noto Sans (OFL-1.1) glyphs hosted with the map files.
// Also run by Node (scripts/maps/publish.mjs) to write styles/light.json and styles/dark.json — keep it plain TS.

export type MapTheme = 'light' | 'dark';
export type StyleUrls = { tiles: string; glyphs: string; sprite: string; bounds?: number[]; minzoom?: number; maxzoom?: number };
export const MAP_ATTRIBUTION = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · Fayz Map';

const PALETTE = {
  light: {
    bg: '#F5F3ED', water: '#A8D1EE', waterway: '#86BDE3', park: '#D5EAC4', wood: '#C4DEAE', farmland: '#EEF0DA', sand: '#F1E6C2',
    residential: '#EFEBE2', commercial: '#F2E4D8', institution: '#F0E2EA', cemetery: '#DCE5D5', sport: '#C9E6BF',
    building: '#E2DBD0', buildingLine: '#CFC6B8', major: '#FFCC29', majorCase: '#C99A00', primary: '#FFE38C', primaryCase: '#D8B34A',
    minor: '#FFFFFF', minorCase: '#D3CBBE', path: '#A79E92', rail: '#B3ACA2', boundary: '#9A84B8',
    text: '#26241F', textMuted: '#6E675C', halo: '#FFFFFF', place: '#14130F', water_text: '#2E6A93',
  },
  dark: {
    bg: '#15171A', water: '#1B3A50', waterway: '#245A7C', park: '#1B2A1E', wood: '#1A2A1B', farmland: '#1C1F1A', sand: '#2A2619',
    residential: '#1B1D21', commercial: '#221E1C', institution: '#221C22', cemetery: '#1C231C', sport: '#1C2A1C',
    building: '#272B31', buildingLine: '#323840', major: '#FFCC29', majorCase: '#7A5E00', primary: '#C7A33A', primaryCase: '#5C4A12',
    minor: '#3B4048', minorCase: '#23272C', path: '#5B616A', rail: '#4B5058', boundary: '#8B7AA6',
    text: '#ECE9E2', textMuted: '#A9A397', halo: '#15171A', place: '#FFFFFF', water_text: '#8CC2E6',
  },
};

const width = (stops: [number, number][]) => ['interpolate', ['exponential', 1.45], ['zoom'], ...stops.flat()];
const name = (lang: 'uz' | 'ru') => lang === 'ru'
  ? ['coalesce', ['get', 'name_ru'], ['get', 'name'], ['get', 'name_uz']]
  : ['coalesce', ['get', 'name_uz'], ['get', 'name'], ['get', 'name_ru']];
const poiIcon = ['match', ['get', 'class'],
  'shop', 'poi-shop', ['restaurant', 'cafe', 'fast_food', 'bakery', 'food_court'], 'poi-food',
  ['pharmacy', 'hospital', 'clinic', 'doctors', 'dentist', 'health'], 'poi-health',
  ['school', 'university', 'college', 'kindergarten', 'library'], 'poi-education', ['bank', 'atm', 'bureau_de_change'], 'poi-finance',
  'place_of_worship', 'poi-worship', ['hotel', 'guest_house', 'hostel', 'motel'], 'poi-lodging', 'poi-generic'];

export function buildMapStyle(theme: MapTheme, urls: StyleUrls, lang: 'uz' | 'ru' = 'uz'): Record<string, unknown> {
  const c = PALETTE[theme], label = name(lang);
  const road = (id: string, classes: string[], minzoom: number, color: string, w: [number, number][], extra: Record<string, unknown> = {}) =>
    ({ id, type: 'line', source: 'fayz', 'source-layer': 'road', minzoom, filter: ['in', ['get', 'class'], ['literal', classes]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width(w), ...extra } });
  const MAJOR = ['motorway', 'trunk', 'motorway_link', 'trunk_link'], PRIMARY = ['primary', 'primary_link'], SECONDARY = ['secondary', 'secondary_link', 'tertiary', 'tertiary_link'];
  const MINOR = ['residential', 'unclassified', 'living_street', 'road', 'pedestrian'], SERVICE = ['service', 'track'], PATH = ['footway', 'path', 'cycleway', 'steps'];
  const fill = (cls: string[], color: string, minzoom = 9) => ({ id: `landuse-${cls[0]}`, type: 'fill', source: 'fayz', 'source-layer': 'landuse', minzoom, filter: ['in', ['get', 'class'], ['literal', cls]], paint: { 'fill-color': color } });
  return {
    version: 8, name: `Fayz ${theme === 'dark' ? 'Dark' : 'Light'}`,
    metadata: { 'fayz:schema': 'fayz-v1', 'fayz:theme': theme, license: 'Style: Fayz Market. Data: © OpenStreetMap contributors (ODbL 1.0). Fonts: Noto Sans (OFL 1.1).' },
    glyphs: urls.glyphs, sprite: urls.sprite,
    sources: { fayz: { type: 'vector', tiles: [urls.tiles], minzoom: urls.minzoom ?? 4, maxzoom: urls.maxzoom ?? 14, ...(urls.bounds ? { bounds: urls.bounds } : {}), attribution: MAP_ATTRIBUTION } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': c.bg } },
      fill(['residential'], c.residential, 11), fill(['commercial'], c.commercial, 11), fill(['institution'], c.institution, 12),
      fill(['farmland'], c.farmland), fill(['sand'], c.sand), fill(['wood'], c.wood), fill(['park'], c.park, 10), fill(['sport'], c.sport, 12), fill(['cemetery'], c.cemetery, 12),
      { id: 'water', type: 'fill', source: 'fayz', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'waterway-major', type: 'line', source: 'fayz', 'source-layer': 'waterway', filter: ['in', ['get', 'class'], ['literal', ['river', 'canal']]], paint: { 'line-color': c.waterway, 'line-width': width([[8, 0.6], [14, 3], [18, 10]]) } },
      { id: 'waterway-minor', type: 'line', source: 'fayz', 'source-layer': 'waterway', minzoom: 12, filter: ['!', ['in', ['get', 'class'], ['literal', ['river', 'canal']]]], paint: { 'line-color': c.waterway, 'line-width': width([[12, 0.5], [18, 3]]) } },
      { id: 'building', type: 'fill', source: 'fayz', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 15, 1] } },
      { id: 'boundary-region', type: 'line', source: 'fayz', 'source-layer': 'boundary', filter: ['in', ['get', 'admin_level'], ['literal', ['2', '4']]], paint: { 'line-color': c.boundary, 'line-width': width([[4, 0.8], [12, 2]]), 'line-dasharray': [3, 2], 'line-opacity': 0.8 } },
      { id: 'boundary-district', type: 'line', source: 'fayz', 'source-layer': 'boundary', minzoom: 8, filter: ['==', ['get', 'admin_level'], '6'], paint: { 'line-color': c.boundary, 'line-width': width([[8, 0.5], [14, 1.2]]), 'line-dasharray': [2, 2], 'line-opacity': 0.55 } },
      road('path', PATH, 14, c.path, [[14, 0.8], [18, 2.5]], { 'line-dasharray': [1.5, 1.5] }),
      road('service-case', SERVICE, 13, c.minorCase, [[13, 1.5], [18, 9]]), road('service', SERVICE, 13, c.minor, [[13, 0.8], [18, 7]]),
      road('minor-case', MINOR, 12, c.minorCase, [[12, 1.5], [14, 4], [18, 18]]), road('minor', MINOR, 12, c.minor, [[12, 0.8], [14, 2.8], [18, 15]]),
      road('secondary-case', SECONDARY, 9, c.minorCase, [[9, 1.2], [14, 7], [18, 24]]), road('secondary', SECONDARY, 9, c.minor, [[9, 0.6], [14, 5.5], [18, 21]]),
      road('primary-case', PRIMARY, 7, c.primaryCase, [[7, 1.2], [14, 8.5], [18, 28]]), road('primary', PRIMARY, 7, c.primary, [[7, 0.8], [14, 6.5], [18, 25]]),
      road('major-case', MAJOR, 5, c.majorCase, [[5, 1.2], [14, 10], [18, 32]]), road('major', MAJOR, 5, c.major, [[5, 0.8], [14, 8], [18, 29]]),
      { id: 'rail', type: 'line', source: 'fayz', 'source-layer': 'rail', paint: { 'line-color': c.rail, 'line-width': width([[9, 0.8], [16, 2.5]]), 'line-dasharray': [3, 2] } },
      { id: 'water-label', type: 'symbol', source: 'fayz', 'source-layer': 'waterway', minzoom: 12, filter: ['has', 'name'], layout: { 'symbol-placement': 'line', 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': 0.05 }, paint: { 'text-color': c.water_text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'road-label', type: 'symbol', source: 'fayz', 'source-layer': 'road', minzoom: 13, filter: ['has', 'name'], layout: { 'symbol-placement': 'line', 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 17, 14], 'text-max-angle': 30, 'symbol-spacing': 280 }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } },
      { id: 'housenumber', type: 'symbol', source: 'fayz', 'source-layer': 'housenumber', minzoom: 16, layout: { 'text-field': ['get', 'housenumber'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-padding': 2 }, paint: { 'text-color': c.textMuted, 'text-halo-color': c.halo, 'text-halo-width': 1.2 } },
      { id: 'poi', type: 'symbol', source: 'fayz', 'source-layer': 'poi', minzoom: 15, filter: ['has', 'name'], layout: { 'icon-image': poiIcon, 'icon-size': 0.85, 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true }, paint: { 'text-color': c.textMuted, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      { id: 'place-minor', type: 'symbol', source: 'fayz', 'source-layer': 'place', minzoom: 14, filter: ['in', ['get', 'class'], ['literal', ['hamlet', 'neighbourhood', 'quarter', 'locality', 'isolated_dwelling']]], layout: { 'text-field': label, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8 }, paint: { 'text-color': c.textMuted, 'text-halo-color': c.halo, 'text-halo-width': 1.6 } },
      { id: 'place-village', type: 'symbol', source: 'fayz', 'source-layer': 'place', minzoom: 10, filter: ['in', ['get', 'class'], ['literal', ['village', 'suburb']]], layout: { 'text-field': label, 'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 15, 15], 'text-max-width': 8 }, paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } },
      { id: 'place-town', type: 'symbol', source: 'fayz', 'source-layer': 'place', filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]], layout: { 'text-field': label, 'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 12, 12, 18], 'text-max-width': 8 }, paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 2 } },
    ],
  };
}
