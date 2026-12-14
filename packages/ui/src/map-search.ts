// Fayz Map Engine V1 — independent address search and reverse lookup on the device, from the regional OSM index
// (scripts/maps/build-search.mjs). No search API is called. Results say how sure they are:
//   precision 'house'  — an OSM house number (exact point),  'street' — a street (approximate point on it),
//   'locality' — a city/village/mahalla centre, 'poi' — a named place. Missing data is never invented.
import { normalizeHouse, normalizeText, tokens } from './map-normalize';
import { anyOfflineFile, offlineFile, type RegionInfo } from './map-offline';

type Index = { v: number; region: string; places: [string, string, string, number, number][]; streets: [string, string, number, number[]][]; houses: [number, string, number, number][]; pois: [string, string, string, number, number][] };
export type Precision = 'house' | 'street' | 'locality' | 'poi';
export type SearchResult = { kind: Precision; label: string; detail: string; lat: number; lng: number; exact: boolean; score: number };
export type ReverseResult = { text: string; precision: Precision; meters: number };

type Prepared = { idx: Index; placeTok: string[][]; streetTok: string[][]; poiTok: string[][]; housesByStreet: Map<number, number[]> };
const cache = new Map<string, Promise<Prepared>>();
const nameTokens = (name: string, alt: string) => [...new Set([name, ...alt.split('|')].flatMap(n => tokens(n)))];

/** Loads a region index: the offline package first (works without internet), else the server copy. */
export function loadIndex(base: string, region: RegionInfo): Promise<Prepared> {
  const key = `${region.id}@${region.version}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      const stored = await offlineFile(region.id, region.version, region.search.path) || await anyOfflineFile(region.search.path);
      const text = stored ? await stored.text() : await fetch(`${base}/${region.search.path}`).then(r => { if (!r.ok) throw new Error(`Manzillar roʻyxati yuklanmadi (${r.status})`); return r.text(); });
      const idx = JSON.parse(text) as Index;
      const housesByStreet = new Map<number, number[]>();
      idx.houses.forEach((h, i) => { if (h[0] >= 0) (housesByStreet.get(h[0]) || housesByStreet.set(h[0], []).get(h[0])!).push(i); });
      return { idx, placeTok: idx.places.map(p => nameTokens(p[0], p[1])), streetTok: idx.streets.map(s => nameTokens(s[0], s[1])), poiTok: idx.pois.map(p => nameTokens(p[0], p[1])), housesByStreet };
    })();
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
  }
  return hit;
}

const D = 1e5;
const metres = (aLat: number, aLng: number, bLat: number, bLng: number) => { const k = Math.PI / 180, x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * k) * 111320, y = (bLat - aLat) * 110540; return Math.hypot(x, y); };
/** Every query token must be a prefix of some name token; full-word matches score higher. */
function score(q: string[], name: string[]): number {
  let s = 0;
  for (const t of q) { let best = 0; for (const n of name) { if (n === t) { best = 3; break; } if (n.startsWith(t)) best = Math.max(best, t.length >= 3 ? 2 : 1); } if (!best) return 0; s += best; }
  return s;
}
const placeName = (p: Prepared, i: number) => i >= 0 ? p.idx.places[i]?.[0] ?? '' : '';

/** Search: «Al-Xorazmiy 28», «Urganch», «dorixona», «Хива» … `near` (map centre) breaks ties by distance. */
export async function searchAddress(base: string, region: RegionInfo, query: string, near?: { lat: number; lng: number }, limit = 8): Promise<SearchResult[]> {
  const p = await loadIndex(base, region);
  const all = tokens(query); if (!all.length) return [];
  // A trailing number (or «12a», «2/1») is a house number when the rest names a street.
  const house = all.length > 1 && /^\d+[a-z0-9]*$/.test(all.at(-1)!) ? normalizeHouse(all.at(-1)!) : null;
  const words = house ? all.slice(0, -1) : all;
  const out: SearchResult[] = [];
  const dist = (lat: number, lng: number) => near ? metres(near.lat, near.lng, lat / D, lng / D) : 0;
  p.streetTok.forEach((tk, i) => {
    const sc = score(words, tk); if (!sc) return;
    const s = p.idx.streets[i], town = placeName(p, s[2]);
    if (house) {
      for (const h of p.housesByStreet.get(i) || []) {
        const row = p.idx.houses[h], num = normalizeHouse(row[1]);
        if (num === house) out.push({ kind: 'house', label: `${s[0]}, ${row[1]}`, detail: town, lat: row[2] / D, lng: row[3] / D, exact: true, score: sc + 10 });
        else if (num.startsWith(house)) out.push({ kind: 'house', label: `${s[0]}, ${row[1]}`, detail: town, lat: row[2] / D, lng: row[3] / D, exact: false, score: sc + 5 });
      }
    }
    if (s[3].length) { const m = Math.floor(s[3].length / 4) * 2; out.push({ kind: 'street', label: s[0], detail: town, lat: s[3][m] / D, lng: s[3][m + 1] / D, exact: false, score: sc + (house ? 0 : 2) }); }
  });
  if (!house) {
    p.placeTok.forEach((tk, i) => { const sc = score(words, tk); if (sc) { const pl = p.idx.places[i]; out.push({ kind: 'locality', label: pl[0], detail: pl[2], lat: pl[3] / D, lng: pl[4] / D, exact: false, score: sc + (['city', 'town'].includes(pl[2]) ? 3 : 1) }); } });
    p.poiTok.forEach((tk, i) => { const sc = score(words, tk); if (sc) { const po = p.idx.pois[i]; out.push({ kind: 'poi', label: po[0], detail: po[2], lat: po[3] / D, lng: po[4] / D, exact: true, score: sc }); } });
  }
  out.sort((a, b) => b.score - a.score || dist(a.lat * D, a.lng * D) - dist(b.lat * D, b.lng * D));
  const seen = new Set<string>();
  return out.filter(r => { const k = `${r.kind}|${normalizeText(r.label)}|${Math.round(r.lat * 500)}|${Math.round(r.lng * 500)}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}

/**
 * Reverse lookup of a map point: house number within 40 m, otherwise the street within 120 m, otherwise the nearest
 * locality. The caller shows the precision; anything but 'house' must be checked by the customer.
 */
export async function reverseLookup(base: string, region: RegionInfo, lat: number, lng: number): Promise<ReverseResult | null> {
  const p = await loadIndex(base, region);
  let bestH = -1, dH = Infinity;
  p.idx.houses.forEach((h, i) => { const m = metres(lat, lng, h[2] / D, h[3] / D); if (m < dH) { dH = m; bestH = i; } });
  let bestS = -1, dS = Infinity;
  p.idx.streets.forEach((s, i) => { for (let j = 0; j < s[3].length; j += 2) { const m = metres(lat, lng, s[3][j] / D, s[3][j + 1] / D); if (m < dS) { dS = m; bestS = i; } } });
  let bestP = -1, dP = Infinity;
  p.idx.places.forEach((pl, i) => { const m = metres(lat, lng, pl[3] / D, pl[4] / D); if (m < dP) { dP = m; bestP = i; } });
  const town = (i: number) => placeName(p, i);
  if (bestH >= 0 && dH <= 40) {
    const h = p.idx.houses[bestH], st = h[0] >= 0 ? p.idx.streets[h[0]] : null;
    const street = st ? st[0] : '', where = st ? town(st[2]) : bestP >= 0 ? p.idx.places[bestP][0] : '';
    return { text: [street && `${street}, ${h[1]}`, !street && `${h[1]}-uy`, where].filter(Boolean).join(', '), precision: 'house', meters: Math.round(dH) };
  }
  if (bestS >= 0 && dS <= 120) { const st = p.idx.streets[bestS]; return { text: [st[0], town(st[2])].filter(Boolean).join(', '), precision: 'street', meters: Math.round(dS) }; }
  if (bestP >= 0 && dP <= 8000) return { text: p.idx.places[bestP][0], precision: 'locality', meters: Math.round(dP) };
  return null;
}
