/**
 * What a marker/route update may do to the map camera.
 * - `fit`    show every marker and the route;
 * - `center` go to the first marker (nothing to fit);
 * - `keep`   leave the camera exactly where the person left it.
 *
 * `refit` is the optional counter of live maps: the camera moves only on the first draw and when the counter changes
 * (first courier position, a «recenter» tap). Every other live update must keep the camera — centring on the first
 * marker here would pull the view back to the destination on each courier position and push the courier off screen.
 * Without `refit` (static maps) each update fits or centres, as before.
 */
export type CameraMove = 'fit' | 'center' | 'keep';
export function cameraMove(o: { fit?: boolean; picker?: boolean; refit?: number; lastFit: number | null; points: number }): CameraMove {
  if (o.refit !== undefined && o.lastFit === o.refit) return 'keep';
  if (o.fit && o.points > 1) return 'fit';
  return o.picker || o.points === 0 ? 'keep' : 'center';
}
