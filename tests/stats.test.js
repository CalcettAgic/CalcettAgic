import { describe, expect, it } from 'vitest';
import {
  BOARDS, FUN_BOARDS, MIN_GK_TURNS, buildBoards, buildEntries, formString, improvement, improvementFromExtremes, medal, overallSeries, overallTrend,
  qualityLabel, rankBy, winRate,
} from '../src/lib/stats.js';

const attrs = (o = {}) => ({
  pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, stamina: 60, vision: 60,
  gk_reflexes: 40, gk_positioning: 40, gk_handling: 40, gk_diving: 40, gk_kicking: 40, ...o,
});

const stat = (id, o = {}) => ({
  player_id: id, games: 0, wins: 0, draws: 0, losses: 0, goals: 0, own_goals: 0, mvps: 0, declined: 0,
  avg_rating: null, avg_fair_play: null, rated_matches: 0, ...o,
});

const profile = (id, name, role = 'MID') => ({ id, full_name: name, nickname: null, preferred_role: role });

describe('rankBy', () => {
  const entries = ['Anna', 'Bruno', 'Carla', 'Dario'].map((name) => ({ name, v: 0 }));

  it('sorts descending, shares the rank on ties and drops non positive values', () => {
    const values = { Anna: 5, Bruno: 5, Carla: 3, Dario: 0 };
    const rows = rankBy(entries, (e) => values[e.name]);
    expect(rows.map((r) => [r.entry.name, r.rank])).toEqual([['Anna', 1], ['Bruno', 1], ['Carla', 3]]);
  });

  it('uses the tie break before the alphabetical order', () => {
    const rows = rankBy(entries.slice(0, 2), () => 4, { tieBreak: (a, b) => (a.name === 'Bruno' ? -1 : 1) });
    expect(rows.map((r) => r.entry.name)).toEqual(['Bruno', 'Anna']);
  });

  it('stops at the limit by rank, so every tied player within the limit is kept', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, v: 9 - i }));
    expect(rankBy(many, (e) => e.v, { limit: 3 })).toHaveLength(3);
    const tied = Array.from({ length: 10 }, (_, i) => ({ name: `T${i}`, v: 5 }));
    const rows = rankBy([...tied, { name: 'Z', v: 1 }], (e) => e.v, { limit: 3 });
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.rank === 1)).toBe(true);
  });
});

describe('overall series and improvement', () => {
  it('computes the change from the first and last snapshot only', () => {
    const first = attrs();
    const last = attrs({ passing: 70, vision: 70 });
    const change = improvementFromExtremes({ first, last, first_at: '2026-12-01', last_at: '2026-12-10' }, 'MID');
    expect(change).toBeGreaterThan(0);
    expect(improvementFromExtremes({ first, last: first, first_at: '2026-12-01', last_at: '2026-12-01' }, 'MID')).toBeNull();
    expect(improvementFromExtremes(undefined)).toBeNull();
    expect(improvementFromExtremes({ first: { pace: 1 }, last, first_at: 'a', last_at: 'b' })).toBeNull();
  });

  it('orders snapshots by date and computes the change for the preferred role', () => {
    const history = [
      { changed_at: '2026-12-10T10:00:00Z', attributes: attrs({ passing: 70, vision: 70 }), reason: 'match' },
      { changed_at: '2026-12-01T10:00:00Z', attributes: attrs(), reason: 'admin' },
      { changed_at: '2026-12-05T10:00:00Z', attributes: { pace: 50 }, reason: 'admin' },
    ];
    const series = overallSeries(history, 'MID');
    expect(series).toHaveLength(2);
    expect(series[0].value).toBe(60);
    expect(series[1].value).toBeGreaterThan(60);
    expect(improvement(series)).toBe(series[1].value - 60);
    expect(improvement(series.slice(0, 1))).toBeNull();
  });

  it('compares the latest Overall with the one 30 days ago, or with the first rating when younger', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const point = (at, value) => ({ at, value });
    const old = [point('2026-11-01T10:00:00Z', 60), point('2026-11-15T10:00:00Z', 64), point('2026-12-10T10:00:00Z', 62)];
    expect(overallTrend(old, now)).toEqual({ delta: -2, dir: 'down', since: 'month' });
    expect(overallTrend([point('2026-12-01T10:00:00Z', 50), point('2026-12-10T10:00:00Z', 53)], now)).toEqual({ delta: 3, dir: 'up', since: 'start' });
    expect(overallTrend([point('2026-12-01T10:00:00Z', 50), point('2026-12-10T10:00:00Z', 50)], now).dir).toBe('same');
    expect(overallTrend([point('2026-12-01T10:00:00Z', 50)], now)).toBeNull();
  });
});

describe('boards', () => {
  const profiles = [profile('a', 'Anna', 'FWD'), profile('b', 'Bruno', 'DEF'), profile('c', 'Carla')];
  const statsRows = [
    stat('a', { games: 4, wins: 3, goals: 5, mvps: 2, own_goals: 1, avg_rating: '8.20', rated_matches: 3 }),
    stat('b', { games: 5, wins: 3, goals: 5, mvps: 0, draws: 2, avg_rating: '7.10', rated_matches: 2, declined: 4 }),
    stat('c', { games: 0 }),
  ];
  const attributes = { a: attrs({ shooting: 90, dribbling: 90 }), b: attrs({ defending: 90, physical: 90 }), c: null };
  const entries = buildEntries({ profiles, statsRows, attributes, histories: {} });
  const board = (id, defs = BOARDS) => buildBoards(entries, defs).find((b) => b.id === id);

  it('ranks scorers with fewer games ahead on equal goals', () => {
    expect(board('scorer').rows.map((r) => [r.entry.name, r.rank])).toEqual([['Anna', 1], ['Bruno', 1]]);
    expect(board('scorer').rows[0].entry.name).toBe('Anna');
  });

  it('ranks players by role quality and skips the ones never rated', () => {
    expect(board('attacker').rows[0].entry.name).toBe('Anna');
    expect(board('defender')).toBeUndefined();
    expect(board('overall').rows.map((r) => r.entry.name)).toEqual(['Bruno', 'Anna']);
  });

  it('ranks assists like scorers, with fewer games ahead on equal assists', () => {
    const withAssists = buildEntries({
      profiles, attributes, statsRows: [stat('a', { games: 4, assists: 3 }), stat('b', { games: 2, assists: 3 }), stat('c', { games: 1, assists: 1 })],
    });
    const rows = buildBoards(withAssists, BOARDS).find((b) => b.id === 'assistman').rows;
    expect(rows.map((r) => [r.entry.name, r.rank, r.note])).toEqual([['Bruno', 1, 'in 2 partite'], ['Anna', 1, 'in 4 partite'], ['Carla', 3, 'in 1 partite']]);
  });

  it('ranks goalkeepers by fewer goals conceded per turn, only from 2 recorded turns, and lets a clean sheet count', () => {
    const keepers = buildEntries({
      profiles, attributes,
      statsRows: [stat('a', { games: 4, gk_turns: 4, conceded: 6 }), stat('b', { games: 3, gk_turns: 3, conceded: 0 }), stat('c', { games: 1, gk_turns: 1, conceded: 0 })],
    });
    const rows = buildBoards(keepers, BOARDS).find((b) => b.id === 'keeper').rows;
    expect(rows.map((r) => [r.entry.name, r.value, r.note])).toEqual([['Bruno', '0.00', '3 turni in porta'], ['Anna', '1.50', '4 turni in porta']]);
    expect(MIN_GK_TURNS).toBe(2);
  });

  it('can rank from the lowest value, keeping zeros and dropping missing values', () => {
    const rows = rankBy([{ name: 'A', v: 2 }, { name: 'B', v: 0 }, { name: 'C', v: null }, { name: 'D', v: 1 }], (e) => e.v, { lowest: true });
    expect(rows.map((r) => [r.entry.name, r.rank])).toEqual([['B', 1], ['D', 2], ['A', 3]]);
  });

  it('only lists players with MVPs, rating averages from closed matches and wins with percentage', () => {
    expect(board('mvp').rows.map((r) => r.entry.name)).toEqual(['Anna']);
    expect(board('rating').rows.map((r) => [r.entry.name, r.value])).toEqual([['Anna', '8.20'], ['Bruno', '7.10']]);
    expect(board('wins').rows[0].note).toBe('75% su 4');
  });

  it('computes the fun boards from the same data', () => {
    expect(board('owngoal', FUN_BOARDS).rows.map((r) => r.entry.name)).toEqual(['Anna']);
    expect(board('draws', FUN_BOARDS).rows.map((r) => r.entry.name)).toEqual(['Bruno']);
    expect(board('ghost', FUN_BOARDS).rows[0].value).toBe('4');
  });
});

describe('small helpers', () => {
  it('formats medals, win rate, form and quality labels', () => {
    expect([medal(1), medal(2), medal(3), medal(4)]).toEqual(['🥇', '🥈', '🥉', '4°']);
    expect(winRate({ wins: 3, games: 4 })).toBe(75);
    expect(winRate({ wins: 0, games: 0 })).toBe(0);
    expect(formString([
      { team: 'A', score_a: 3, score_b: 1 }, { team: 'B', score_a: 3, score_b: 1 }, { team: 'A', score_a: 2, score_b: 2 },
    ])).toEqual(['V', 'S', 'P']);
    expect(qualityLabel(90)).toBe('Partitona');
    expect(qualityLabel(40)).toBe('Da dimenticare');
    expect(qualityLabel(null)).toBeNull();
  });
});
