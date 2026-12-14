// Fayz Navigation Engine V1 — transport profiles: who may use a way, in which direction, and the EXPECTED (not legal)
// speed used for ETA. Posted limits come only from explicit `maxspeed` tags and only ever cap the expected speed.
// Rules follow OSM access tagging (access → vehicle → motor_vehicle → motorcar|motorcycle; bicycle; foot) with
// conservative defaults; docs/v2/ROUTING_RESTRICTIONS.md lists every rule and what is NOT supported.
export const PROFILES = ['car', 'moto', 'bike', 'foot'] as const;
export type Profile = typeof PROFILES[number];
export const PROFILE_BIT: Record<Profile, number> = { car: 0, moto: 1, bike: 2, foot: 3 };
export type Tags = Record<string, string>;

/** Road classes the graph keeps (index = class code). */
export const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track', 'road',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'pedestrian', 'footway', 'path', 'cycleway', 'steps', 'bridleway'] as const;
export type RoadClass = typeof CLASSES[number];
export const classCode = (h: string) => (CLASSES as readonly string[]).indexOf(h);

// Default access by class when no access tag says otherwise. Motorways: motor vehicles only. Trunk: no pedestrians
// or cyclists by default here (conservative — Uzbek trunk roads rarely have sidewalks; a `foot=yes` tag opens it).
const DEFAULT: Record<string, [boolean, boolean, boolean, boolean]> = {
  motorway: [true, true, false, false], motorway_link: [true, true, false, false],
  trunk: [true, true, false, false], trunk_link: [true, true, false, false],
  primary: [true, true, true, true], primary_link: [true, true, true, true], secondary: [true, true, true, true], secondary_link: [true, true, true, true],
  tertiary: [true, true, true, true], tertiary_link: [true, true, true, true], unclassified: [true, true, true, true], residential: [true, true, true, true],
  living_street: [true, true, true, true], service: [true, true, true, true], track: [true, true, true, true], road: [true, true, true, true],
  pedestrian: [false, false, false, true], footway: [false, false, false, true], steps: [false, false, false, true],
  path: [false, false, true, true], cycleway: [false, false, true, true], bridleway: [false, false, false, true],
};
// Expected free-flow speeds (km/h) — operational assumptions for a delivery courier, deliberately below typical limits.
const SPEED: Record<Profile, Partial<Record<string, number>>> = {
  // Class assumptions for a cautious delivery driver (no urban/rural tag in the data: a middle value is used).
  car: { motorway: 85, trunk: 68, primary: 56, secondary: 46, tertiary: 38, unclassified: 28, residential: 24, living_street: 10, service: 14, track: 12, road: 24,
    motorway_link: 45, trunk_link: 40, primary_link: 35, secondary_link: 30, tertiary_link: 28 },
  // Scooter/motorcycle delivery: capped at 60 km/h, motorways not used (mopeds are not allowed there).
  moto: { trunk: 55, primary: 50, secondary: 42, tertiary: 36, unclassified: 28, residential: 24, living_street: 10, service: 14, track: 12, road: 24,
    trunk_link: 35, primary_link: 32, secondary_link: 30, tertiary_link: 28 },
  bike: { primary: 15, secondary: 15, tertiary: 15, unclassified: 15, residential: 14, living_street: 10, service: 12, track: 10, road: 14, cycleway: 16, path: 11,
    primary_link: 14, secondary_link: 14, tertiary_link: 14, footway: 8, pedestrian: 8 },
  foot: { primary: 4.5, secondary: 4.5, tertiary: 4.5, unclassified: 4.5, residential: 4.5, living_street: 4.5, service: 4.5, track: 4.2, road: 4.5,
    pedestrian: 4.6, footway: 4.6, path: 4.2, cycleway: 4.5, steps: 2.5, bridleway: 4, primary_link: 4.5, secondary_link: 4.5, tertiary_link: 4.5 },
};
export const profileAllowsMotorway = (p: Profile) => p === 'car';

const NO = new Set(['no', 'private', 'agricultural', 'forestry', 'delivery_only_never', 'military', 'emergency', 'customers_only_no']);
const YES = new Set(['yes', 'designated', 'permissive', 'official', 'destination', 'customers', 'delivery']);
/** Most specific access tag for the profile wins (OSM hierarchy). undefined = no tag. */
function accessTag(t: Tags, p: Profile, suffix = ''): string | undefined {
  const chain = p === 'car' ? ['motorcar', 'motor_vehicle', 'vehicle', 'access'] : p === 'moto' ? ['motorcycle', 'moped', 'motor_vehicle', 'vehicle', 'access'] : p === 'bike' ? ['bicycle', 'vehicle', 'access'] : ['foot', 'access'];
  for (const k of chain) { const v = t[k + suffix]; if (v !== undefined) return v.split(';')[0].trim(); }
  return undefined;
}
export type WayAccess = { fwd: boolean; bwd: boolean; destinationOnly: boolean; unknownAccess: boolean };
/** Access of a highway way for a profile, both directions. Construction / proposed / area / closed → none. */
export function wayAccess(t: Tags, p: Profile): WayAccess {
  const none = { fwd: false, bwd: false, destinationOnly: false, unknownAccess: false };
  const h = t.highway;
  if (!h || h === 'construction' || h === 'proposed' || h === 'abandoned' || h === 'platform' || t.area === 'yes' && h !== 'pedestrian') return none;
  // `construction=*` on an open road means works in progress (except minor works) → not routed (conservative).
  if (t.construction && !['no', 'minor'].includes(t.construction)) return none;
  if (t.disused === 'yes' || t.impassable === 'yes' || t.status === 'impassable') return none;
  const def = DEFAULT[h];
  if (!def) return none;
  let allowed = def[PROFILE_BIT[p]];
  if (p === 'moto' && (h === 'motorway' || h === 'motorway_link')) allowed = false;
  // `sidewalk`/`foot` on trunk, `bicycle=yes` on footway etc. open what the class default closes.
  const tag = accessTag(t, p);
  let destinationOnly = false;
  if (tag !== undefined) {
    if (NO.has(tag)) allowed = false;
    else if (YES.has(tag)) { if (p === 'moto' && (h === 'motorway' || h === 'motorway_link')) allowed = false; else allowed = true; destinationOnly = tag === 'destination' || tag === 'customers' || tag === 'delivery'; }
  } else if (p === 'foot' && (h === 'trunk' || h === 'trunk_link') && t.sidewalk && t.sidewalk !== 'no' && t.sidewalk !== 'none') allowed = true;
  if (!allowed) return none;
  // Direction: oneway applies to vehicles; pedestrians walk both ways unless foot:oneway / oneway:foot.
  let fwd = true, bwd = true;
  const ow = (p === 'bike' ? t['oneway:bicycle'] ?? t.oneway : p === 'foot' ? t['oneway:foot'] ?? (h === 'footway' || h === 'pedestrian' || h === 'steps' || h === 'path' ? t.oneway : undefined) : t.oneway);
  const roundabout = t.junction === 'roundabout' || t.junction === 'circular';
  const implied = (h === 'motorway' || h === 'motorway_link' || roundabout) && p !== 'foot';
  if (ow === 'yes' || ow === '1' || ow === 'true' || (implied && ow !== 'no')) bwd = false;
  else if (ow === '-1' || ow === 'reverse') fwd = false;
  if (p === 'bike' && (t['cycleway'] === 'opposite' || t['cycleway'] === 'opposite_lane' || t['cycleway:left'] === 'opposite_lane')) bwd = true;
  // Direction-specific access (access:forward=no …)
  for (const [dir, key] of [['fwd', ':forward'], ['bwd', ':backward']] as const) { const d = accessTag(t, p, key); if (d !== undefined && NO.has(d)) { if (dir === 'fwd') fwd = false; else bwd = false; } }
  return { fwd, bwd, destinationOnly, unknownAccess: tag === undefined && (h === 'track' || h === 'service' || h === 'road') };
}

/** Explicit posted speed (km/h) of a direction, or 0 when not tagged / not numeric. "mph" converted; "none"/"walk" → 0. */
export function postedSpeed(t: Tags, dir: 'forward' | 'backward'): number {
  const raw = t[`maxspeed:${dir}`] ?? t.maxspeed;
  if (!raw) return 0;
  const m = /^(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh)?$/.exec(raw.trim());
  if (!m) return 0;
  const v = Number(m[1]) * (m[2] === 'mph' ? 1.609 : 1);
  return v > 0 && v <= 150 ? Math.round(v) : 0;
}
export const SURFACE_UNPAVED = /^(unpaved|gravel|fine_gravel|compacted|dirt|earth|ground|grass|mud|sand|pebblestone|rock|wood|woodchips)$/;
export function surfaceFactor(t: Tags, p: Profile): number {
  const s = t.surface || '';
  if (SURFACE_UNPAVED.test(s)) return p === 'foot' ? 0.95 : p === 'bike' ? 0.7 : 0.6;
  if (/^(paving_stones|sett|cobblestone|unhewn_cobblestone)$/.test(s)) return p === 'foot' ? 1 : 0.85;
  if (!s && (t.highway === 'track')) return p === 'foot' ? 0.95 : 0.7;
  return 1;
}
/** Expected speed in km/h for a way and direction (null = profile cannot use it). Never above 90 % of a posted limit. */
export function expectedSpeed(t: Tags, p: Profile, dir: 'forward' | 'backward'): { kmh: number; posted: number; source: 'posted-capped' | 'class-default' } {
  const h = t.highway; let v = SPEED[p][h] ?? (p === 'foot' ? 4.5 : p === 'bike' ? 12 : 20);
  v *= surfaceFactor(t, p);
  const posted = postedSpeed(t, dir);
  if (posted && (p === 'car' || p === 'moto') && v > posted * 0.9) return { kmh: Math.round(posted * 0.9 * 10) / 10, posted, source: 'posted-capped' };
  return { kmh: Math.round(v * 10) / 10, posted, source: 'class-default' };
}

// ---- Node barriers -------------------------------------------------------------------------------------------
const MOTOR_BLOCK = new Set(['bollard', 'block', 'jersey_barrier', 'cycle_barrier', 'chain', 'kissing_gate', 'stile', 'turnstile', 'full-height_turnstile', 'motorcycle_barrier', 'log', 'planter']);
const ALL_BLOCK = new Set(['wall', 'fence', 'hedge', 'retaining_wall', 'ditch', 'debris']);
const PASSABLE = new Set(['gate', 'lift_gate', 'swing_gate', 'sliding_gate', 'toll_booth', 'border_control', 'entrance', 'cattle_grid', 'kerb', 'height_restrictor', 'sump_buster', 'spikes', 'bump_gate', 'hampshire_gate']);
/** Bitmask of profiles that may pass a node (bit = PROFILE_BIT). Unknown barrier values block motor vehicles (conservative). */
export function nodePassMask(t: Tags): { mask: number; known: boolean } {
  const b = t.barrier; let mask = 0b1111, known = true;
  if (b) {
    if (ALL_BLOCK.has(b)) mask = 0;
    else if (MOTOR_BLOCK.has(b)) mask = 0b1100;
    else if (!PASSABLE.has(b)) { mask = 0b1100; known = false; }
    if (b === 'kerb' && t.kerb === 'raised') mask &= 0b1101;
  }
  for (const p of PROFILES) { const tag = accessTag(t, p); if (tag !== undefined) { if (NO.has(tag)) mask &= ~(1 << PROFILE_BIT[p]); else if (YES.has(tag) && !ALL_BLOCK.has(b || '')) mask |= 1 << PROFILE_BIT[p]; } }
  return { mask, known };
}
