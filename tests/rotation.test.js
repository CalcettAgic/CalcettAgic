import { describe, expect, it } from 'vitest';
import { applyRotation, moveInRotation, normalizeRotation, rotationSchedule } from '../src/lib/rotation.js';

const team = (...ids) => ids.map((id) => ({ id }));

describe('goalkeeper rotation', () => {
  it('starts with the player in goal and keeps the existing order', () => {
    expect(normalizeRotation(team('a', 'b', 'c'), [])).toEqual(['a', 'b', 'c']);
    expect(normalizeRotation(team('b', 'a', 'c'), ['c', 'a', 'b'])).toEqual(['b', 'c', 'a']);
  });

  it('drops players who left and appends newcomers', () => {
    expect(normalizeRotation(team('a', 'd', 'c'), ['a', 'b', 'c'])).toEqual(['a', 'c', 'd']);
  });

  it('a new first player is moved into the goal slot', () => {
    const { team: next, rotation } = applyRotation(team('a', 'b', 'c'), ['c', 'a', 'b']);
    expect(next.map((p) => p.id)).toEqual(['c', 'b', 'a']);
    expect(rotation).toEqual(['c', 'a', 'b']);
  });

  it('moves entries up and down within bounds', () => {
    expect(moveInRotation(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveInRotation(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
  });

  it('splits the match duration into equal turns covering every minute', () => {
    expect(rotationSchedule(['a', 'b', 'c', 'd', 'e'], 60).map((t) => [t.from, t.to]))
      .toEqual([[0, 12], [12, 24], [24, 36], [36, 48], [48, 60]]);
    const odd = rotationSchedule(['a', 'b', 'c'], 50);
    expect(odd[0].from).toBe(0);
    expect(odd.at(-1).to).toBe(50);
    expect(rotationSchedule([], 60)).toEqual([]);
  });
});
