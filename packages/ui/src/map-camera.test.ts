import { describe, expect, it } from 'vitest';
import { cameraMove } from './map-camera';

describe('map camera on marker updates', () => {
  it('live map: fits on the first draw and on every refit change', () => {
    expect(cameraMove({ fit: true, refit: 0, lastFit: null, points: 2 })).toBe('fit');
    expect(cameraMove({ fit: true, refit: 1, lastFit: 0, points: 40 })).toBe('fit');
  });
  it('live map: a courier position without a refit never moves the camera', () => {
    expect(cameraMove({ fit: true, refit: 1, lastFit: 1, points: 2 })).toBe('keep');
    expect(cameraMove({ fit: true, refit: 1, lastFit: 1, points: 1 })).toBe('keep');
  });
  it('static map: unchanged behaviour — fit several points, centre a single one', () => {
    expect(cameraMove({ fit: true, lastFit: null, points: 3 })).toBe('fit');
    expect(cameraMove({ fit: true, lastFit: null, points: 1 })).toBe('center');
    expect(cameraMove({ lastFit: null, points: 2 })).toBe('center');
  });
  it('picker and empty maps are never moved', () => {
    expect(cameraMove({ picker: true, lastFit: null, points: 1 })).toBe('keep');
    expect(cameraMove({ lastFit: null, points: 0 })).toBe('keep');
  });
});
