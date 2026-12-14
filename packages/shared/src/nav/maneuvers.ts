// Fayz Navigation Engine V1 — turn-by-turn maneuvers from the legal route's edges and road topology.
// An instruction is produced only where the geometry supports it; short ambiguous pieces become "davom eting".
import { bearing, turnAngle } from './geo';
import { edgeAllowed, edgeGeometry, edgeTo, SEG, type Graph } from './graph';
import type { Profile } from './profiles';
import type { Route } from './router';

export type ManeuverType = 'depart' | 'continue' | 'slight_right' | 'right' | 'sharp_right' | 'slight_left' | 'left' | 'sharp_left' | 'uturn' | 'roundabout' | 'arrive';
export type Maneuver = { type: ManeuverType; atDistanceM: number; edgeIndex: number; lat: number; lng: number; street: string; exit?: number; angle?: number };
export type Lang = 'uz' | 'ru';

const streetName = (g: Graph, e: number, lang: Lang) => { const n = g.segName[e >> 1]; if (n < 0) return ''; const [name, uz, ru] = g.names[n]; return (lang === 'ru' ? ru || name : uz || name) || ''; };
const headingOut = (g: Graph, e: number) => { const p = edgeGeometry(g, e); return bearing(p[0][0], p[0][1], p[1][0], p[1][1]); };
const headingIn = (g: Graph, e: number) => { const p = edgeGeometry(g, e); return bearing(p.at(-2)![0], p.at(-2)![1], p.at(-1)![0], p.at(-1)![1]); };
function classify(angle: number): ManeuverType {
  const a = Math.abs(angle), r = angle > 0;
  if (a < 22) return 'continue';
  if (a < 50) return r ? 'slight_right' : 'slight_left';
  if (a < 125) return r ? 'right' : 'left';
  if (a < 165) return r ? 'sharp_right' : 'sharp_left';
  return 'uturn';
}

export function buildManeuvers(g: Graph, route: Route, profile: Profile, lang: Lang = 'uz'): Maneuver[] {
  const out: Maneuver[] = []; const e0 = route.edges[0];
  out.push({ type: 'depart', atDistanceM: 0, edgeIndex: 0, lat: route.from.lat, lng: route.from.lng, street: streetName(g, e0, lang) });
  let along = route.edgeDistances[0];
  for (let i = 1; i < route.edges.length; i++) {
    const e = route.edges[i - 1], f = route.edges[i], node = edgeTo(g, e);
    const inRb = (g.segFlags[e >> 1] & SEG.ROUNDABOUT) !== 0, outRb = (g.segFlags[f >> 1] & SEG.ROUNDABOUT) !== 0;
    if (!inRb && outRb) {
      // Count exits passed until leaving the roundabout.
      let exit = 0, j = i;
      while (j < route.edges.length && (g.segFlags[route.edges[j] >> 1] & SEG.ROUNDABOUT)) {
        const v = edgeTo(g, route.edges[j]);
        for (let k = g.outStart[v]; k < g.outStart[v + 1]; k++) { const x = g.outEdge[k]; if (!(g.segFlags[x >> 1] & SEG.ROUNDABOUT) && edgeAllowed(g, x, profile)) { exit++; break; } }
        j++;
      }
      const leave = route.edges[Math.min(j, route.edges.length - 1)];
      out.push({ type: 'roundabout', atDistanceM: Math.round(along), edgeIndex: i, lat: g.nodeLat[node], lng: g.nodeLng[node], street: streetName(g, leave, lang), exit: Math.max(1, exit) });
      for (; i < j; i++) along += route.edgeDistances[i];
      i--; continue;
    }
    if (inRb && outRb) { along += route.edgeDistances[i]; continue; }
    const angle = turnAngle(headingIn(g, e), headingOut(g, f));
    let type = classify(angle);
    // A real choice exists only where another usable road leaves the node; otherwise a bend is not a maneuver.
    let choices = 0; for (let k = g.outStart[node]; k < g.outStart[node + 1]; k++) { const x = g.outEdge[k]; if ((x >> 1) !== (e >> 1) && edgeAllowed(g, x, profile)) choices++; }
    const sameName = g.segName[e >> 1] >= 0 && g.segName[e >> 1] === g.segName[f >> 1];
    if (choices <= 1 && type !== 'uturn') type = 'continue';
    if (type !== 'continue' || (!sameName && g.segName[f >> 1] >= 0 && choices > 1)) out.push({ type, atDistanceM: Math.round(along), edgeIndex: i, lat: g.nodeLat[node], lng: g.nodeLng[node], street: streetName(g, f, lang), angle: Math.round(angle) });
    along += route.edgeDistances[i];
  }
  out.push({ type: 'arrive', atDistanceM: route.distanceM, edgeIndex: route.edges.length - 1, lat: route.to.lat, lng: route.to.lng, street: '' });
  return out;
}

const UZ: Record<ManeuverType, string> = { depart: 'Yoʻlga chiqing', continue: 'Toʻgʻriga davom eting', slight_right: 'Biroz oʻngga buriling', right: 'Oʻngga buriling', sharp_right: 'Keskin oʻngga buriling', slight_left: 'Biroz chapga buriling', left: 'Chapga buriling', sharp_left: 'Keskin chapga buriling', uturn: 'Qayriling (berk koʻcha)', roundabout: 'Aylanma harakatga kiring', arrive: 'Manzilga yetib keldingiz' };
const RU: Record<ManeuverType, string> = { depart: 'Начните движение', continue: 'Продолжайте прямо', slight_right: 'Плавно поверните направо', right: 'Поверните направо', sharp_right: 'Резко поверните направо', slight_left: 'Плавно поверните налево', left: 'Поверните налево', sharp_left: 'Резко поверните налево', uturn: 'Развернитесь (тупик)', roundabout: 'Въезжайте на круговое движение', arrive: 'Вы прибыли' };
export function maneuverText(m: Maneuver, lang: Lang = 'uz'): string {
  const base = (lang === 'ru' ? RU : UZ)[m.type];
  if (m.type === 'roundabout') return lang === 'ru' ? `${base}, ${m.exit}-й съезд${m.street ? ` на ${m.street}` : ''}` : `${base}, ${m.exit}-chiqishdan chiqing${m.street ? ` — ${m.street}` : ''}`;
  if (m.type === 'arrive') return base;
  if (!m.street) return base;
  if (m.type === 'depart') return lang === 'ru' ? `${base} по ${m.street}` : `${m.street} boʻylab ${base.toLowerCase()}`;
  return lang === 'ru' ? `${base} на ${m.street}` : `${base}: ${m.street}`;
}
export const formatMeters = (m: number, lang: Lang = 'uz') => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} ${lang === 'ru' ? 'км' : 'km'}`;
