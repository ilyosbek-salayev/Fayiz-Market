// Synthetic OSM fixtures for deterministic routing tests (not shipped data). Grid coordinates: x → longitude,
// y → latitude, 0.001° steps (~83 m × 111 m) around Urgench.
import { buildGraph, type OsmInput, type OsmNode } from './graph';
import type { Tags } from './profiles';

export const at = (x: number, y: number) => ({ lat: 41.55 + y * 0.001, lng: 60.63 + x * 0.001 });
export type FixWay = [id: number, refs: number[], tags: Tags];
export type FixRel = [id: number, tags: Tags, members: [type: 'n' | 'w', ref: number, role: string][]];
export function fixture(nodes: Record<number, [number, number, Tags?]>, ways: FixWay[], rels: FixRel[] = [], snapBarriers: [number, number][][] = []) {
  const map = new Map<number, OsmNode>();
  for (const [id, [x, y, tags]] of Object.entries(nodes)) { const p = at(x, y); map.set(Number(id), { id: Number(id), ...p, tags }); }
  const input: OsmInput = { nodes: map, ways: ways.map(([id, refs, tags]) => ({ id, refs, tags })), relations: rels.map(([id, tags, members]) => ({ id, tags, members: members.map(([type, ref, role]) => ({ type, ref, role })) })), snapBarriers };
  return buildGraph(input, { region: 'test', version: 'test-1', source: { synthetic: true }, bounds: [60.62, 41.54, 60.66, 41.58] }).graph;
}
