import { describe, expect, it } from 'vitest';
import { canEnterResult, goalsFromStats, matchPhase, missingScorersMessage, outcome, timeLeft, validateResult } from '../src/lib/results.js';

const now = new Date('2026-12-20T20:00:00Z');
const base = { status: 'scheduled', starts_at: '2026-12-20T18:00:00Z', created_by: 'org' };

describe('matchPhase', () => {
  it('follows the match lifecycle', () => {
    expect(matchPhase({ ...base, starts_at: '2026-12-21T18:00:00Z' }, now)).toBe('upcoming');
    expect(matchPhase(base, now)).toBe('awaiting_result');
    expect(matchPhase({ ...base, result_at: 'x', ratings_close_at: '2026-12-22T18:00:00Z' }, now)).toBe('voting');
    expect(matchPhase({ ...base, result_at: 'x', ratings_close_at: '2026-12-20T19:00:00Z' }, now)).toBe('closing');
    expect(matchPhase({ ...base, result_at: 'x', finalized_at: 'y' }, now)).toBe('finalized');
    expect(matchPhase({ ...base, status: 'cancelled' }, now)).toBe('cancelled');
  });
});

describe('canEnterResult', () => {
  it('allows organizer and admins on started, open matches', () => {
    expect(canEnterResult(base, { id: 'org', app_role: 'user' }, now)).toBe(true);
    expect(canEnterResult(base, { id: 'x', app_role: 'admin' }, now)).toBe(true);
    expect(canEnterResult(base, { id: 'x', app_role: 'user' }, now)).toBe(false);
    expect(canEnterResult({ ...base, finalized_at: 'y' }, { id: 'org', app_role: 'user' }, now)).toBe(false);
    expect(canEnterResult({ ...base, starts_at: '2026-12-21T18:00:00Z' }, { id: 'org', app_role: 'user' }, now)).toBe(false);
  });
});

describe('result validation', () => {
  const teamOf = (id) => ({ a1: 'A', b1: 'B' })[id];

  it('own goals count for the other team', () => {
    expect(goalsFromStats([{ player_id: 'a1', goals: 2, own_goals: 1 }, { player_id: 'b1', goals: 1 }], teamOf))
      .toEqual({ A: 2, B: 2 });
  });

  it('rejects invalid scores and scorers exceeding the score', () => {
    expect(validateResult(3, 2, [{ player_id: 'a1', goals: 3 }], teamOf)).toBeNull();
    expect(validateResult(1, 2, [{ player_id: 'a1', goals: 2 }], teamOf)).toMatch(/superano/);
    expect(validateResult(-1, 2, [], teamOf)).toMatch(/valido/);
    expect(validateResult(1.5, 2, [], teamOf)).toMatch(/valido/);
  });

  it('warns, without blocking, when some goals of the result have no scorer', () => {
    expect(missingScorersMessage(10, 1, [], teamOf)).toMatch(/nessun marcatore/);
    expect(missingScorersMessage(3, 2, [{ player_id: 'a1', goals: 3 }, { player_id: 'b1', goals: 2 }], teamOf)).toBeNull();
    expect(missingScorersMessage(3, 2, [{ player_id: 'a1', goals: 1 }], teamOf)).toBe('Mancano i marcatori di 2 gol della Squadra A e 2 gol della Squadra B: quei gol non contano per il Capocannoniere.');
    expect(missingScorersMessage(1, 2, [{ player_id: 'a1', goals: 1 }], teamOf)).toMatch(/2 gol della Squadra B/);
    // Un autogol vale come gol della squadra avversaria.
    expect(missingScorersMessage(1, 1, [{ player_id: 'a1', goals: 1 }, { player_id: 'a1', own_goals: 1 }], teamOf)).toBeNull();
    expect(missingScorersMessage(0, 0, [], teamOf)).toBeNull();
    expect(missingScorersMessage(NaN, 2, [], teamOf)).toBeNull();
  });

  it('checks that assists and goals conceded by goalkeepers fit the score of each team', () => {
    expect(validateResult(3, 2, [{ player_id: 'a1', assists: 3 }, { player_id: 'b1', assists: 2 }], teamOf)).toBeNull();
    expect(validateResult(3, 2, [{ player_id: 'a1', assists: 4 }], teamOf)).toMatch(/assist/);
    expect(validateResult(3, 2, [{ player_id: 'a1', conceded: 2 }, { player_id: 'b1', conceded: 3 }], teamOf)).toBeNull();
    expect(validateResult(3, 2, [{ player_id: 'a1', conceded: 3 }], teamOf)).toMatch(/subiti/);
    expect(validateResult(3, 0, [{ player_id: 'b1', conceded: 0 }, { player_id: 'a1', conceded: null }], teamOf)).toBeNull();
  });
});

describe('helpers', () => {
  it('formats time left and outcomes', () => {
    expect(timeLeft('2026-12-22T21:30:00Z', now)).toBe('2 g 1 h');
    expect(timeLeft('2026-12-20T20:45:00Z', now)).toBe('45 min');
    expect(timeLeft('2026-12-20T19:00:00Z', now)).toBe('scaduto');
    expect(outcome({ score_a: 3, score_b: 1 }, 'A')).toBe('win');
    expect(outcome({ score_a: 3, score_b: 1 }, 'B')).toBe('loss');
    expect(outcome({ score_a: 2, score_b: 2 }, 'B')).toBe('draw');
    expect(outcome({ score_a: null }, 'A')).toBeNull();
  });
});
