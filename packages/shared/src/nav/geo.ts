// Fayz Navigation Engine V1 — geometry helpers (WGS84, metres). Plain TS: also run by Node build scripts.
export type LL = { lat: number; lng: number };
const R = 6371008.8, RAD = Math.PI / 180;

export function haversine(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * RAD, dLng = (bLng - aLng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Initial bearing a→b in degrees 0–360 (0 = north, clockwise). */
export function bearing(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const y = Math.sin((bLng - aLng) * RAD) * Math.cos(bLat * RAD);
  const x = Math.cos(aLat * RAD) * Math.sin(bLat * RAD) - Math.sin(aLat * RAD) * Math.cos(bLat * RAD) * Math.cos((bLng - aLng) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
/** Signed turn angle from heading a to heading b in degrees (-180…180, positive = right turn). */
export const turnAngle = (a: number, b: number) => ((b - a + 540) % 360) - 180;
export const angleDiff = (a: number, b: number) => Math.abs(turnAngle(a, b));

/** Local equirectangular projection around a latitude (metres), accurate to < 0.1 % over a few km. */
export function projector(lat0: number) {
  const kx = Math.cos(lat0 * RAD) * R * RAD, ky = R * RAD;
  return { x: (lng: number) => lng * kx, y: (lat: number) => lat * ky, kx, ky };
}
/** Closest point of segment a–b to p; t in [0,1]; distance in metres. */
export function projectToSegment(pLat: number, pLng: number, aLat: number, aLng: number, bLat: number, bLng: number) {
  const P = projector(pLat);
  const ax = P.x(aLng), ay = P.y(aLat), bx = P.x(bLng), by = P.y(bLat), px = P.x(pLng), py = P.y(pLat);
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  return { t, lat: qy / P.ky, lng: qx / P.kx, dist: Math.hypot(px - qx, py - qy) };
}
/** True when segments p1–p2 and q1–q2 properly intersect (used to refuse snapping across canals, walls, fences). */
export function segmentsIntersect(p1: LL, p2: LL, q1: LL, q2: LL): boolean {
  const o = (a: LL, b: LL, c: LL) => Math.sign((b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng));
  const o1 = o(p1, p2, q1), o2 = o(p1, p2, q2), o3 = o(q1, q2, p1), o4 = o(q1, q2, p2);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

// ---- Encoded polyline (precision 1e-5, Google polyline algorithm format; no library needed) ----
export function encodePolyline(points: [number, number][], precision = 5): string {
  const f = 10 ** precision; let out = '', pLat = 0, pLng = 0;
  const enc = (v: number) => { let s = v < 0 ? ~(v << 1) : v << 1; let r = ''; while (s >= 0x20) { r += String.fromCharCode((0x20 | (s & 0x1f)) + 63); s >>= 5; } return r + String.fromCharCode(s + 63); };
  for (const [lat, lng] of points) { const a = Math.round(lat * f), b = Math.round(lng * f); out += enc(a - pLat) + enc(b - pLng); pLat = a; pLng = b; }
  return out;
}
export function decodePolyline(str: string, precision = 5): [number, number][] {
  const f = 10 ** precision, out: [number, number][] = []; let i = 0, lat = 0, lng = 0;
  const dec = () => { let r = 0, s = 0, b: number; do { if (i >= str.length) throw new Error('bad polyline'); b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { lat += dec(); lng += dec(); out.push([lat / f, lng / f]); }
  return out;
}
