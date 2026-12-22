import { describe, expect, it } from 'vitest';
import { radarPoints } from '../src/components/pesPanel.js';

describe('radarPoints', () => {
  it('puts the first axis straight up and clamps values to 0-99', () => {
    const [top, right] = radarPoints([99, 99, 99, 99, 99, 99], 75, 75, 50);
    expect(top[0]).toBeCloseTo(75);
    expect(top[1]).toBeCloseTo(25);
    expect(right[0]).toBeGreaterThan(75);
    const clamped = radarPoints([500, -20, 'x', 0, 0, 0], 75, 75, 50);
    expect(clamped[0][1]).toBeCloseTo(25);
    expect(clamped[1]).toEqual([75, 75]);
    expect(clamped[2]).toEqual([75, 75]);
  });

  it('draws one point per axis, spread evenly around the centre', () => {
    const points = radarPoints([99, 99, 99, 99, 99, 99], 0, 0, 10);
    expect(points).toHaveLength(6);
    for (const [x, y] of points) expect(Math.hypot(x, y)).toBeCloseTo(10);
  });
});
