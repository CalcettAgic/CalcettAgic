import { describe, expect, it } from 'vitest';
import { presenceCells, presenceState, presenceSummary, presenceUnanswered } from '../src/lib/presences.js';

const row = (id, extra = {}) => ({ id, starts_at: `2026-12-${String(id).padStart(2, '0')}T20:00:00Z`, score_a: 3, score_b: 1, mvp_id: null, a: [], t: [], s: [], ...extra });

describe('presenceState', () => {
  it('counts only who was in a team when the result was entered, whatever he had answered', () => {
    expect(presenceState(row(1, { t: [{ team: 'A' }], a: [{ status: 'confirmed' }] }))).toBe('played');
    expect(presenceState(row(1, { t: [{ team: 'B' }] }))).toBe('played');
    expect(presenceState(row(1, { a: [{ status: 'maybe' }] }))).toBe('skipped');
    expect(presenceState(row(1, { a: [{ status: 'declined' }] }))).toBe('skipped');
    expect(presenceState(row(1, { a: [{ status: 'waitlist' }] }))).toBe('skipped');
    expect(presenceState(row(1))).toBe('skipped');
  });

  it('is "injured" when he played and was marked as hurt, never when he did not play', () => {
    expect(presenceState(row(1, { t: [{ team: 'A' }], s: [{ injured: true }] }))).toBe('injured');
    expect(presenceState(row(1, { t: [{ team: 'A' }], s: [{ injured: false }] }))).toBe('played');
    expect(presenceState(row(1, { s: [{ injured: true }] }))).toBe('skipped');
  });

  it('can tell who did not play without having answered, to say it only in the detail', () => {
    expect(presenceUnanswered(row(1))).toBe(true);
    expect(presenceUnanswered(row(1, { a: [{ status: 'maybe' }] }))).toBe(false);
    expect(presenceUnanswered(row(1, { t: [{ team: 'A' }] }))).toBe(false);
  });
});

describe('presenceCells', () => {
  it('keeps the last matches and numbers them over the whole history of the group', () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(i + 1));
    const cells = presenceCells(rows, 'p1', 16);
    expect(cells).toHaveLength(16);
    expect(cells[0].number).toBe(5);
    expect(cells.at(-1).number).toBe(20);
    expect(presenceCells(rows.slice(0, 3), 'p1')).toHaveLength(3);
  });

  it('gives the result of the matches he played from his team, and marks his MVPs only when he played', () => {
    const cells = presenceCells([
      row(1, { t: [{ team: 'A' }], mvp_id: 'p1' }),
      row(2, { t: [{ team: 'B' }], score_a: 3, score_b: 3 }),
      row(3, { t: [{ team: 'B' }], s: [{ injured: true }] }),
      row(4, { a: [{ status: 'declined' }], mvp_id: 'p1' }),
    ], 'p1');
    expect(cells.map((c) => c.result)).toEqual(['win', 'draw', 'loss', null]);
    expect(cells.map((c) => c.mvp)).toEqual([true, false, false, false]);
    expect(cells.map((c) => c.state)).toEqual(['played', 'played', 'injured', 'skipped']);
    expect(cells[0].score).toBe('3–1');
  });

  it('counts how many of the shown matches he played, injured or not', () => {
    const cells = presenceCells([row(1, { t: [{ team: 'A' }] }), row(2), row(3, { t: [{ team: 'A' }], s: [{ injured: true }] })], 'p1');
    expect(presenceSummary(cells)).toEqual({ played: 2, total: 3 });
  });
});
