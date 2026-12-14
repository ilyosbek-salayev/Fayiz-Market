// Fayz Navigation Engine V1 — road graph: build from OSM objects, binary (de)serialisation, spatial index.
// Built from the original OSM extract (scripts/maps/build-graph.mjs), never from simplified map tiles. Segments are
// split at every OSM node shared by routable ways, at barriers and restriction via-nodes, so connectivity is exactly
// OSM's: a bridge over a road shares no node with it and therefore never connects to it.
import { haversine, type LL } from './geo';
import { PROFILES, PROFILE_BIT, classCode, expectedSpeed, nodePassMask, wayAccess, type Profile, type Tags } from './profiles';

export type OsmNode = { id: number; lat: number; lng: number; tags?: Tags };
export type OsmWay = { id: number; tags: Tags; refs: number[] };
export type OsmMember = { type: 'n' | 'w' | 'r'; ref: number; role: string };
export type OsmRelation = { id: number; tags: Tags; members: OsmMember[] };
export type OsmInput = { nodes: Map<number, OsmNode>; ways: OsmWay[]; relations: OsmRelation[]; snapBarriers?: [number, number][][] };

export const GRAPH_FORMAT = 'fayz-graph-1';
export const SEG = { BRIDGE: 1, TUNNEL: 2, ROUNDABOUT: 4, UNPAVED: 8, UNKNOWN_ACCESS: 16, LINK: 32 } as const;
/** Node delay codes (seconds added when a route passes the node). */
export const NODE_DELAY = { traffic_signals: 15, stop: 5, give_way: 3, crossing: 2, mini_roundabout: 4 } as Record<string, number>;

export type GraphMeta = { format: string; region: string; version: string; source: Record<string, unknown>; bounds: number[]; builtAt: string; counts: Record<string, number>; quality: Record<string, number> };
export type Graph = {
  meta: GraphMeta;
  nodeLat: Float64Array; nodeLng: Float64Array; nodeOsm: Float64Array; nodePass: Uint8Array; nodeDelay: Uint8Array;
  segFrom: Int32Array; segTo: Int32Array; segLen: Float32Array; segWay: Float64Array; segName: Int32Array; segClass: Uint8Array; segFlags: Uint8Array;
  segAccess: Uint8Array; segDest: Uint8Array; segSpeed: Uint8Array; segPosted: Uint8Array; segDelay: Uint16Array; segGeomStart: Int32Array; segGeomCount: Int32Array;
  geom: Int32Array; names: [string, string, string][];
  outStart: Int32Array; outEdge: Int32Array;
  /** Forbidden directed-edge sequences (length ≥ 2): flat edges, offsets, profile masks, conditional flag. */
  seqEdges: Int32Array; seqStart: Int32Array; seqMask: Uint8Array; seqConditional: Uint8Array;
  barrierLines: Int32Array; barrierStart: Int32Array;
};

/** Directed edge id ↔ segment + direction (0 = along OSM geometry, 1 = against). */
export const edgeSeg = (e: number) => e >> 1, edgeDir = (e: number) => e & 1, reverseEdge = (e: number) => e ^ 1;
export const edgeFrom = (g: Graph, e: number) => edgeDir(e) ? g.segTo[e >> 1] : g.segFrom[e >> 1];
export const edgeTo = (g: Graph, e: number) => edgeDir(e) ? g.segFrom[e >> 1] : g.segTo[e >> 1];
export const edgeAllowed = (g: Graph, e: number, p: Profile) => (g.segAccess[e >> 1] >> (PROFILE_BIT[p] * 2 + (e & 1)) & 1) === 1;
/** Expected km/h of a directed edge for a profile (0.5 km/h units in storage). */
export const edgeKmh = (g: Graph, e: number, p: Profile) => g.segSpeed[(e >> 1) * 8 + PROFILE_BIT[p] * 2 + (e & 1)] / 2;
export const edgePosted = (g: Graph, e: number) => g.segPosted[(e >> 1) * 2 + (e & 1)];
/** Stable identifier of a segment across rebuilds of the same data: OSM way + its two end node ids. */
export const segmentKey = (g: Graph, s: number) => `${g.segWay[s]}:${g.nodeOsm[g.segFrom[s]]}-${g.nodeOsm[g.segTo[s]]}`;
export function segmentGeometry(g: Graph, s: number): [number, number][] {
  const out: [number, number][] = []; const a = g.segGeomStart[s], n = g.segGeomCount[s];
  for (let i = 0; i < n; i++) out.push([g.geom[(a + i) * 2] / 1e6, g.geom[(a + i) * 2 + 1] / 1e6]);
  return out;
}
export function edgeGeometry(g: Graph, e: number): [number, number][] { const pts = segmentGeometry(g, e >> 1); return e & 1 ? pts.reverse() : pts; }

const ROUTABLE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track|road|pedestrian|footway|path|cycleway|steps|bridleway|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/;

type Built = { graph: Graph; warnings: string[] };
export function buildGraph(input: OsmInput, meta: { region: string; version: string; source: Record<string, unknown>; bounds: number[]; builtAt?: string }): Built {
  const warnings: string[] = [];
  const ways = input.ways.filter(w => ROUTABLE.test(w.tags.highway || '') && w.refs.length >= 2 && w.refs.every(r => input.nodes.has(r)));
  const access = ways.map(w => PROFILES.map(p => wayAccess(w.tags, p)));
  const usable = ways.map((_, i) => access[i].some(a => a.fwd || a.bwd));
  // Which OSM nodes split segments: shared by 2+ routable ways or repeated, ends, barriers, delays, restriction vias.
  const use = new Map<number, number>();
  ways.forEach((w, i) => { if (!usable[i]) return; w.refs.forEach((r, k) => use.set(r, (use.get(r) || 0) + (k === 0 || k === w.refs.length - 1 ? 2 : 1))); });
  const splitters = new Set<number>();
  for (const [id, n] of use) { if (n >= 2) splitters.add(id); const t = input.nodes.get(id)!.tags; if (t && (t.barrier || t.access || t.motor_vehicle || t.foot)) splitters.add(id); }
  for (const rel of input.relations) for (const m of rel.members) if (m.type === 'n' && m.role === 'via') splitters.add(m.ref);
  const nodeIndex = new Map<number, number>(); const nodeIds: number[] = [];
  const idx = (osm: number) => { let i = nodeIndex.get(osm); if (i === undefined) { i = nodeIds.length; nodeIndex.set(osm, i); nodeIds.push(osm); } return i; };
  const nameIndex = new Map<string, number>(); const names: [string, string, string][] = [];
  const S = { from: [] as number[], to: [] as number[], len: [] as number[], way: [] as number[], name: [] as number[], cls: [] as number[], flags: [] as number[], acc: [] as number[], dest: [] as number[], speed: [] as number[], posted: [] as number[], delay: [] as number[], gStart: [] as number[], gCount: [] as number[] };
  const geom: number[] = [];
  const wayFirstSeg = new Map<number, number[]>(); // OSM way id → its segment ids (in order)
  let speedKnown = 0, speedTotal = 0, unpaved = 0, onewayTagged = 0, accessTagged = 0, surfaceTagged = 0, lengthTotal = 0;
  ways.forEach((w, wi) => {
    if (!usable[wi]) return;
    const t = w.tags; const key = `${t.name || ''}\u0000${t['name:uz'] || ''}\u0000${t['name:ru'] || ''}`;
    let nm = -1; if (t.name || t['name:uz'] || t['name:ru']) { nm = nameIndex.get(key) ?? -1; if (nm < 0) { nm = names.length; names.push([t.name || '', t['name:uz'] || '', t['name:ru'] || '']); nameIndex.set(key, nm); } }
    let accBits = 0, destBits = 0, unknownAccess = false;
    PROFILES.forEach((_p, pi) => { const a = access[wi][pi]; if (a.fwd) accBits |= 1 << (pi * 2); if (a.bwd) accBits |= 1 << (pi * 2 + 1); if (a.destinationOnly) destBits |= 3 << (pi * 2); if (a.unknownAccess) unknownAccess = true; });
    let flags = 0; if (t.bridge && t.bridge !== 'no') flags |= SEG.BRIDGE; if (t.tunnel && t.tunnel !== 'no') flags |= SEG.TUNNEL;
    if (t.junction === 'roundabout' || t.junction === 'circular') flags |= SEG.ROUNDABOUT;
    if (/^(unpaved|gravel|fine_gravel|compacted|dirt|earth|ground|grass|mud|sand)$/.test(t.surface || '')) flags |= SEG.UNPAVED;
    if (unknownAccess) flags |= SEG.UNKNOWN_ACCESS; if (/_link$/.test(t.highway)) flags |= SEG.LINK;
    const speeds: number[] = []; const posted: number[] = [];
    for (const p of PROFILES) for (const dir of ['forward', 'backward'] as const) { const v = expectedSpeed(t, p, dir); speeds.push(Math.min(255, Math.round(v.kmh * 2))); }
    posted.push(expectedSpeed(t, 'car', 'forward').posted, expectedSpeed(t, 'car', 'backward').posted);
    const segs: number[] = [];
    let start = 0;
    for (let k = 1; k < w.refs.length; k++) {
      if (k < w.refs.length - 1 && !splitters.has(w.refs[k])) continue;
      const refs = w.refs.slice(start, k + 1);
      const pts = refs.map(r => input.nodes.get(r)!);
      let len = 0; for (let j = 1; j < pts.length; j++) len += haversine(pts[j - 1].lat, pts[j - 1].lng, pts[j].lat, pts[j].lng);
      if (len < 0.05 && refs[0] === refs.at(-1)) { start = k; continue; }
      // Barriers inside a segment (not split points) still block the profiles they block.
      let segAcc = accBits, delay = 0;
      for (let j = 0; j < refs.length; j++) {
        const nt = pts[j].tags; if (!nt) continue;
        if (j > 0 && j < refs.length - 1) { const pm = nodePassMask(nt).mask; PROFILES.forEach((_, pi) => { if (!(pm >> pi & 1)) segAcc &= ~(3 << (pi * 2)); }); }
        if (j > 0 && j < refs.length - 1) delay += NODE_DELAY[nt.highway || ''] || 0;
      }
      const s = S.from.length;
      S.from.push(idx(refs[0])); S.to.push(idx(refs.at(-1)!)); S.len.push(len); S.way.push(w.id); S.name.push(nm); S.cls.push(classCode(t.highway)); S.flags.push(flags);
      S.acc.push(segAcc); S.dest.push(destBits); S.speed.push(...speeds); S.posted.push(...posted); S.delay.push(Math.min(65535, delay));
      S.gStart.push(geom.length / 2); S.gCount.push(pts.length); for (const p of pts) geom.push(Math.round(p.lat * 1e6), Math.round(p.lng * 1e6));
      segs.push(s); start = k;
      speedTotal += len; if (posted[0] || posted[1]) speedKnown += len; if (flags & SEG.UNPAVED) unpaved += len; lengthTotal += len;
      if (t.oneway || t.junction) onewayTagged += len; if (t.access || t.motor_vehicle || t.vehicle || t.motorcar || t.foot || t.bicycle) accessTagged += len; if (t.surface) surfaceTagged += len;
    }
    wayFirstSeg.set(w.id, segs);
  });
  const nNodes = nodeIds.length, nSegs = S.from.length;
  const nodeLat = new Float64Array(nNodes), nodeLng = new Float64Array(nNodes), nodeOsm = new Float64Array(nNodes), nodePass = new Uint8Array(nNodes), nodeDelay = new Uint8Array(nNodes);
  let barriersUnknown = 0, barriers = 0;
  nodeIds.forEach((osm, i) => {
    const n = input.nodes.get(osm)!; nodeLat[i] = n.lat; nodeLng[i] = n.lng; nodeOsm[i] = osm;
    const pm = n.tags ? nodePassMask(n.tags) : { mask: 15, known: true }; nodePass[i] = pm.mask;
    if (n.tags?.barrier) { barriers++; if (!pm.known) barriersUnknown++; }
    nodeDelay[i] = NODE_DELAY[n.tags?.highway || ''] || 0;
  });
  // CSR adjacency of directed edges by start node.
  const deg = new Int32Array(nNodes + 1);
  for (let s = 0; s < nSegs; s++) { deg[S.from[s] + 1]++; deg[S.to[s] + 1]++; }
  for (let i = 0; i < nNodes; i++) deg[i + 1] += deg[i];
  const outStart = deg.slice(), fill = deg.slice(0, nNodes), outEdge = new Int32Array(nSegs * 2);
  for (let s = 0; s < nSegs; s++) { outEdge[fill[S.from[s]]++] = s * 2; outEdge[fill[S.to[s]]++] = s * 2 + 1; }

  const graph: Graph = {
    // builtAt = the data timestamp when given, so the same input always gives the same bytes (reproducible checksum).
    meta: { format: GRAPH_FORMAT, ...meta, builtAt: meta.builtAt || new Date().toISOString(), counts: {}, quality: {} },
    nodeLat, nodeLng, nodeOsm, nodePass, nodeDelay,
    segFrom: Int32Array.from(S.from), segTo: Int32Array.from(S.to), segLen: Float32Array.from(S.len), segWay: Float64Array.from(S.way), segName: Int32Array.from(S.name),
    segClass: Uint8Array.from(S.cls), segFlags: Uint8Array.from(S.flags), segAccess: Uint8Array.from(S.acc), segDest: Uint8Array.from(S.dest), segSpeed: Uint8Array.from(S.speed),
    segPosted: Uint8Array.from(S.posted), segDelay: Uint16Array.from(S.delay), segGeomStart: Int32Array.from(S.gStart), segGeomCount: Int32Array.from(S.gCount),
    geom: Int32Array.from(geom), names, outStart, outEdge,
    seqEdges: new Int32Array(0), seqStart: new Int32Array(1), seqMask: new Uint8Array(0), seqConditional: new Uint8Array(0),
    barrierLines: new Int32Array(0), barrierStart: new Int32Array(1),
  };
  const r = buildRestrictions(graph, input, wayFirstSeg, warnings);
  graph.seqEdges = Int32Array.from(r.edges); graph.seqStart = Int32Array.from(r.start); graph.seqMask = Uint8Array.from(r.mask); graph.seqConditional = Uint8Array.from(r.cond);
  const bl: number[] = [], bs: number[] = [0];
  for (const line of input.snapBarriers || []) { if (line.length < 2) continue; for (const [lat, lng] of line) bl.push(Math.round(lat * 1e6), Math.round(lng * 1e6)); bs.push(bl.length / 2); }
  graph.barrierLines = Int32Array.from(bl); graph.barrierStart = Int32Array.from(bs);
  const comps = components(graph, 'car');
  graph.meta.counts = { nodes: nNodes, segments: nSegs, directedEdges: nSegs * 2, names: names.length, restrictions: r.stats.total, restrictionsApplied: r.stats.applied, restrictionsMalformed: r.stats.malformed, restrictionsNotApplicable: r.stats.notApplicable, restrictionsConditional: r.stats.conditional, forbiddenSequences: r.start.length - 1, barriers, barriersUnknown, barrierLines: bs.length - 1, carComponents: comps.count, carLargestComponentShare: comps.largestShare };
  const pct = (v: number) => lengthTotal ? Math.round((v / lengthTotal) * 1000) / 10 : 0;
  graph.meta.quality = { roadKm: Math.round(lengthTotal / 100) / 10, postedSpeedPct: pct(speedKnown), onewayOrJunctionTaggedPct: pct(onewayTagged), accessTaggedPct: pct(accessTagged), surfaceTaggedPct: pct(surfaceTagged), unpavedPct: pct(unpaved) };
  return { graph, warnings };
}

/** Turn restriction relations → forbidden directed-edge sequences (see docs/v2/ROUTING_RESTRICTIONS.md). */
function buildRestrictions(g: Graph, input: OsmInput, waySegs: Map<number, number[]>, warnings: string[]) {
  const edges: number[] = [], start: number[] = [0], mask: number[] = [], cond: number[] = [];
  const stats = { total: 0, applied: 0, malformed: 0, notApplicable: 0, conditional: 0 };
  const nodeOf = new Map<number, number>(); for (let i = 0; i < g.nodeOsm.length; i++) nodeOf.set(g.nodeOsm[i], i);
  const push = (seq: number[], m: number, c: boolean) => { edges.push(...seq); start.push(edges.length); mask.push(m); cond.push(c ? 1 : 0); };
  const incident = (way: number, node: number) => (waySegs.get(way) || []).filter(s => g.segFrom[s] === node || g.segTo[s] === node);
  const into = (s: number, node: number) => g.segTo[s] === node ? s * 2 : s * 2 + 1;   // directed edge ending at node
  const outof = (s: number, node: number) => g.segFrom[s] === node ? s * 2 : s * 2 + 1; // directed edge starting at node
  for (const rel of input.relations) {
    if (rel.tags.type !== 'restriction') continue;
    stats.total++;
    let kind = rel.tags.restriction, m = 0b0111; let conditional = false;
    const modeKeys = Object.keys(rel.tags).filter(k => /^restriction:(motorcar|motor_vehicle|vehicle|motorcycle|bicycle|hgv|bus|psv|conditional)$/.test(k));
    if (!kind && modeKeys.length) {
      const k = modeKeys[0]; kind = rel.tags[k];
      if (k === 'restriction:conditional') { conditional = true; kind = kind.split('@')[0].trim(); }
      m = k.endsWith(':motorcar') ? 0b0001 : k.endsWith(':motorcycle') ? 0b0010 : k.endsWith(':bicycle') ? 0b0100 : /:(motor_vehicle)$/.test(k) ? 0b0011 : /:(vehicle|conditional)$/.test(k) ? 0b0111 : 0;
    }
    for (const ex of (rel.tags.except || '').split(';').map(s => s.trim())) { if (ex === 'bicycle') m &= ~0b0100; if (ex === 'motorcar') m &= ~0b0001; if (ex === 'motorcycle' || ex === 'moped') m &= ~0b0010; }
    if (!kind || !m) { stats.notApplicable++; continue; }
    if (conditional) stats.conditional++;
    const from = rel.members.filter(x => x.role === 'from' && x.type === 'w'), to = rel.members.filter(x => x.role === 'to' && x.type === 'w'), via = rel.members.filter(x => x.role === 'via');
    if (!from.length || !to.length || !via.length || (via[0].type === 'n' && via.length !== 1)) { stats.malformed++; warnings.push(`restriction r${rel.id}: missing from/via/to`); continue; }
    const only = kind.startsWith('only_');
    if (!only && !kind.startsWith('no_')) { stats.notApplicable++; continue; }
    if (via[0].type === 'n') {
      const v = nodeOf.get(via[0].ref);
      if (v === undefined) { stats.malformed++; warnings.push(`restriction r${rel.id}: via node not on a routable way`); continue; }
      const ins = from.flatMap(f => incident(f.ref, v).map(s => into(s, v)));
      const outs = to.flatMap(f => incident(f.ref, v).map(s => outof(s, v)));
      if (!ins.length || !outs.length) { stats.malformed++; warnings.push(`restriction r${rel.id}: from/to not at via node`); continue; }
      if (only && ins.length > 1 && from.length === 1 && (waySegs.get(from[0].ref) || []).length > 0 && incident(from[0].ref, v).length > 1) { stats.malformed++; warnings.push(`restriction r${rel.id}: only_ with from way passing through via`); continue; }
      for (const e of ins) {
        if (only) { for (let k = g.outStart[v]; k < g.outStart[v + 1]; k++) { const f = g.outEdge[k]; if (!outs.includes(f) && (f >> 1) !== (e >> 1)) push([e, f], m, conditional); } }
        else for (const f of outs) push([e, f], m, conditional);
      }
      stats.applied++;
    } else {
      // via way(s): walk the via chain from the node shared with `from` to the node shared with `to`.
      const viaWays = via.filter(x => x.type === 'w').map(x => x.ref);
      const viaSegs = viaWays.flatMap(w => waySegs.get(w) || []);
      const fromSegs = from.flatMap(f => waySegs.get(f.ref) || []), toSegs = to.flatMap(f => waySegs.get(f.ref) || []);
      const nodesOf = (segs: number[]) => new Set(segs.flatMap(s => [g.segFrom[s], g.segTo[s]]));
      const fn = nodesOf(fromSegs), tn = nodesOf(toSegs);
      const startNode = [...nodesOf(viaSegs)].find(n => fn.has(n)), endNode = [...nodesOf(viaSegs)].find(n => tn.has(n) && n !== startNode);
      if (startNode === undefined || endNode === undefined) { stats.malformed++; warnings.push(`restriction r${rel.id}: via way not connected`); continue; }
      // Path through via segments (they form a simple chain).
      const path: number[] = []; let cur = startNode; const left = new Set(viaSegs);
      while (cur !== endNode) { const s = [...left].find(x => g.segFrom[x] === cur || g.segTo[x] === cur); if (s === undefined) break; left.delete(s); const e = outof(s, cur); path.push(e); cur = edgeTo(g, e); }
      if (cur !== endNode) { stats.malformed++; warnings.push(`restriction r${rel.id}: via chain broken`); continue; }
      const ins = fromSegs.filter(s => g.segFrom[s] === startNode || g.segTo[s] === startNode).map(s => into(s, startNode));
      const outs = toSegs.filter(s => g.segFrom[s] === endNode || g.segTo[s] === endNode).map(s => outof(s, endNode));
      for (const e of ins) {
        if (only) {
          for (let k = g.outStart[startNode]; k < g.outStart[startNode + 1]; k++) { const f = g.outEdge[k]; if (f !== path[0] && (f >> 1) !== (e >> 1)) push([e, f], m, conditional); }
          for (let k = g.outStart[endNode]; k < g.outStart[endNode + 1]; k++) { const f = g.outEdge[k]; if (!outs.includes(f) && (f >> 1) !== (path.at(-1)! >> 1)) push([e, ...path, f], m, conditional); }
        } else for (const f of outs) push([e, ...path, f], m, conditional);
      }
      stats.applied++;
    }
  }
  return { edges, start, mask, cond, stats };
}

/** Weakly connected components for a profile (for the data-quality report and OUTSIDE/NO_ROUTE diagnostics). */
export function components(g: Graph, p: Profile) {
  const n = g.nodeLat.length, comp = new Int32Array(n).fill(-1); let count = 0, largest = 0;
  const bit = PROFILE_BIT[p] * 2;
  for (let i = 0; i < n; i++) {
    if (comp[i] >= 0) continue;
    let has = false; for (let k = g.outStart[i]; k < g.outStart[i + 1]; k++) if ((g.segAccess[g.outEdge[k] >> 1] >> bit & 3) !== 0) { has = true; break; }
    if (!has) continue;
    const stack = [i]; comp[i] = count; let size = 0;
    while (stack.length) { const v = stack.pop()!; size++; for (let k = g.outStart[v]; k < g.outStart[v + 1]; k++) { const e = g.outEdge[k]; if ((g.segAccess[e >> 1] >> bit & 3) === 0) continue; const w = edgeTo(g, e); if (comp[w] < 0) { comp[w] = count; stack.push(w); } } }
    largest = Math.max(largest, size); count++;
  }
  const reached = [...comp].filter(c => c >= 0).length;
  return { count, largestShare: reached ? Math.round((largest / reached) * 1000) / 10 : 0, comp };
}

// ---- Binary format: magic "FZG1", u32 header length, JSON header, 8-byte aligned typed arrays ----
const ARRAYS = ['nodeLat', 'nodeLng', 'nodeOsm', 'nodePass', 'nodeDelay', 'segFrom', 'segTo', 'segLen', 'segWay', 'segName', 'segClass', 'segFlags', 'segAccess', 'segDest', 'segSpeed', 'segPosted', 'segDelay', 'segGeomStart', 'segGeomCount', 'geom', 'outStart', 'outEdge', 'seqEdges', 'seqStart', 'seqMask', 'seqConditional', 'barrierLines', 'barrierStart'] as const;
const CTORS: Record<string, any> = { Float64Array, Float32Array, Int32Array, Uint8Array, Uint16Array };
export function serializeGraph(g: Graph): Uint8Array {
  const layout: { name: string; type: string; length: number; offset: number }[] = []; let offset = 0;
  for (const name of ARRAYS) { const a = (g as any)[name]; offset = Math.ceil(offset / 8) * 8; layout.push({ name, type: a.constructor.name, length: a.length, offset }); offset += a.byteLength; }
  const header = new TextEncoder().encode(JSON.stringify({ meta: g.meta, names: g.names, layout }));
  const base = Math.ceil((8 + header.length) / 8) * 8;
  const out = new Uint8Array(base + offset);
  out.set([0x46, 0x5a, 0x47, 0x31]); new DataView(out.buffer).setUint32(4, header.length, true); out.set(header, 8);
  for (const l of layout) { const a = (g as any)[l.name]; out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), base + l.offset); }
  return out;
}
export function deserializeGraph(buf: ArrayBuffer): Graph {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x46 || u8[1] !== 0x5a || u8[2] !== 0x47 || u8[3] !== 0x31) throw new Error('not a Fayz graph');
  const hl = new DataView(buf).getUint32(4, true), head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + hl)));
  if (head.meta.format !== GRAPH_FORMAT) throw new Error(`graph format ${head.meta.format} is not supported`);
  const base = Math.ceil((8 + hl) / 8) * 8, g: any = { meta: head.meta, names: head.names };
  for (const l of head.layout) g[l.name] = new CTORS[l.type](buf, base + l.offset, l.length);
  return g as Graph;
}

// ---- Spatial index (uniform grid) of segments, built lazily on the device ----
export type SegIndex = { cell: number; minLat: number; minLng: number; cols: number; rows: number; cells: Map<number, number[]> };
export function buildSegIndex(g: Graph, cell = 0.0015): SegIndex {
  const [minLng, minLat, maxLng, maxLat] = g.meta.bounds;
  const cols = Math.ceil((maxLng - minLng) / cell) + 1, rows = Math.ceil((maxLat - minLat) / cell) + 1, cells = new Map<number, number[]>();
  for (let s = 0; s < g.segFrom.length; s++) {
    const a = g.segGeomStart[s], n = g.segGeomCount[s], seen = new Set<number>();
    for (let i = 0; i < n; i++) {
      const c = Math.floor((g.geom[(a + i) * 2 + 1] / 1e6 - minLng) / cell) + Math.floor((g.geom[(a + i) * 2] / 1e6 - minLat) / cell) * cols;
      if (!seen.has(c)) { seen.add(c); (cells.get(c) || cells.set(c, []).get(c)!).push(s); }
      if (i > 0) { // long straight pieces: also the cells in between
        const la = g.geom[(a + i - 1) * 2] / 1e6, lo = g.geom[(a + i - 1) * 2 + 1] / 1e6, lb = g.geom[(a + i) * 2] / 1e6, lob = g.geom[(a + i) * 2 + 1] / 1e6;
        const steps = Math.ceil(Math.max(Math.abs(lb - la), Math.abs(lob - lo)) / cell);
        for (let k = 1; k < steps; k++) { const cc = Math.floor((lo + (lob - lo) * k / steps - minLng) / cell) + Math.floor((la + (lb - la) * k / steps - minLat) / cell) * cols; if (!seen.has(cc)) { seen.add(cc); (cells.get(cc) || cells.set(cc, []).get(cc)!).push(s); } }
      }
    }
  }
  return { cell, minLat, minLng, cols, rows, cells };
}
export function segmentsNear(ix: SegIndex, p: LL, radiusM: number): number[] {
  const r = Math.ceil((radiusM / 111000) / ix.cell) + 1, cx = Math.floor((p.lng - ix.minLng) / ix.cell), cy = Math.floor((p.lat - ix.minLat) / ix.cell), out = new Set<number>();
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) { if (x < 0 || y < 0 || x >= ix.cols || y >= ix.rows) continue; for (const s of ix.cells.get(x + y * ix.cols) || []) out.add(s); }
  return [...out];
}
