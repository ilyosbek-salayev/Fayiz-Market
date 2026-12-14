// Fayz Navigation Engine V1 — independent legality check of a route, edge by edge (used by tests and the regional
// validation): every edge allowed for the profile in its direction, consecutive edges connected, node barriers
// passable, no forbidden sequence, no U-turn except at a dead end, no closed segment, geometry continuous.
import { haversine } from './geo';
import { PROFILE_BIT, type Profile } from './profiles';
import { edgeAllowed, edgeFrom, edgeGeometry, edgeTo, type Graph } from './graph';
import type { Route } from './router';

export function routeViolations(g: Graph, route: Route, profile: Profile, closed?: Set<number>): string[] {
  const v: string[] = [], bit = PROFILE_BIT[profile], E = route.edges;
  E.forEach((e, i) => {
    if (!edgeAllowed(g, e, profile)) v.push(`edge ${e} not allowed for ${profile}`);
    if (closed?.has(e >> 1)) v.push(`edge ${e} is closed`);
    if (i > 0) {
      const p = E[i - 1], node = edgeTo(g, p);
      if (edgeFrom(g, e) !== node) v.push(`edges ${p}→${e} not connected`);
      if (!(g.nodePass[node] >> bit & 1)) v.push(`barrier at node ${g.nodeOsm[node]}`);
      if ((p >> 1) === (e >> 1) && g.outStart[node + 1] - g.outStart[node] > 1) v.push(`U-turn at node ${g.nodeOsm[node]}`);
    }
  });
  // Forbidden sequences anywhere in the edge list.
  for (let q = 0; q < g.seqStart.length - 1; q++) {
    if (!(g.seqMask[q] >> bit & 1)) continue;
    const a = g.seqStart[q], len = g.seqStart[q + 1] - a;
    for (let i = 0; i + len <= E.length; i++) { let all = true; for (let k = 0; k < len; k++) if (E[i + k] !== g.seqEdges[a + k]) { all = false; break; } if (all) v.push(`forbidden sequence ${q} at ${i}`); }
  }
  // Geometry continuity at every edge boundary (long straight pieces inside one OSM way are source data, not gaps).
  for (let i = 1; i < E.length; i++) { const a = edgeGeometry(g, E[i - 1]).at(-1)!, b = edgeGeometry(g, E[i])[0]; const d = haversine(a[0], a[1], b[0], b[1]); if (d > 1) v.push(`geometry gap of ${Math.round(d)} m between edges ${i - 1} and ${i}`); }
  if (route.geometry.length < 2) v.push('empty geometry');
  return v;
}
