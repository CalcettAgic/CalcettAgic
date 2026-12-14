import { describe, expect, it } from 'vitest';
import { ROLE_WEIGHTS, flatAttributes, overall, roleRating } from '../src/lib/ratings.js';
import { formationSlots, formationsFor } from '../src/lib/formations.js';
import { assignSlots, balanceTeams, imbalance, randomTeams, toPlayer } from '../src/lib/teams.js';

const attrs = (o = {}) => ({
  pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, stamina: 60, vision: 60,
  gk_reflexes: 40, gk_positioning: 40, gk_handling: 40, gk_diving: 40, gk_kicking: 40, ...o,
});

// Generatore pseudo-casuale deterministico per test ripetibili.
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

function makePlayers(n, seed = 1) {
  const rng = seeded(seed);
  const roles = ['DEF', 'MID', 'FWD'];
  return Array.from({ length: n }, (_, i) => {
    const v = () => 30 + Math.round(rng() * 60);
    return toPlayer({
      id: `p${i}`,
      preferred_role: roles[i % 3],
      attrs: attrs({ pace: v(), shooting: v(), passing: v(), dribbling: v(), defending: v(), physical: v(), stamina: v(), vision: v(), gk_reflexes: v() }),
    });
  });
}

describe('ratings', () => {
  it('role weights sum to 1', () => {
    for (const weights of Object.values(ROLE_WEIGHTS)) {
      expect(Object.values(weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    }
  });

  it('overall depends on the preferred role and is null without attributes', () => {
    const striker = attrs({ shooting: 90, defending: 30 });
    expect(overall(striker, 'FWD')).toBeGreaterThan(overall(striker, 'DEF'));
    expect(overall(attrs(), 'MID')).toBe(60);
    expect(overall(null, 'MID')).toBeNull();
    expect(roleRating({ pace: 50 }, 'FWD')).toBeNull();
  });

  it('flat base ratings give the same Overall in every role and reject invalid levels', () => {
    const flat = flatAttributes('57');
    for (const role of ['GK', 'DEF', 'MID', 'FWD']) expect(overall(flat, role)).toBe(57);
    expect([flat.skill_moves, flat.weak_foot]).toEqual([3, 3]);
    for (const bad of [0, 100, 55.5, '', 'abc', null]) expect(flatAttributes(bad)).toBeNull();
  });
});

describe('formations', () => {
  it('every formation has one goal slot plus the outfield players', () => {
    for (let size = 2; size <= 11; size += 1) {
      for (const f of formationsFor(size)) expect(formationSlots(f)).toHaveLength(size);
    }
    expect(formationsFor(5)).toContain('1-2-1');
    expect(formationSlots('2-2').map((s) => s.sector)).toEqual(['GK', 'DEF', 'DEF', 'FWD', 'FWD']);
  });
});

describe('balanceTeams', () => {
  function bruteForceBest(players) {
    const n = players.length;
    let best = Infinity;
    for (let mask = 0; mask < 1 << n; mask += 1) {
      const a = players.filter((_, i) => mask & (1 << i));
      if (Math.abs(a.length * 2 - n) > 1) continue;
      const b = players.filter((_, i) => !(mask & (1 << i)));
      best = Math.min(best, imbalance(a, b));
    }
    return best;
  }

  it('finds the optimal split for even and odd groups', () => {
    for (const [n, seed] of [[10, 3], [9, 7], [8, 11]]) {
      const players = makePlayers(n, seed);
      const { a, b, cost } = balanceTeams(players);
      expect(a.length + b.length).toBe(n);
      expect(Math.abs(a.length - b.length)).toBeLessThanOrEqual(1);
      expect(cost).toBeCloseTo(bruteForceBest(players), 9);
    }
  });

  it('respects locked players', () => {
    const players = makePlayers(10, 5);
    const locks = { p0: 'A', p1: 'A', p2: 'B' };
    const { a, b } = balanceTeams(players, { locks });
    expect(a.map((p) => p.id)).toEqual(expect.arrayContaining(['p0', 'p1']));
    expect(b.map((p) => p.id)).toContain('p2');
    expect(() => balanceTeams(players, { locks: { p0: 'A', p1: 'A', p2: 'A', p3: 'A', p4: 'A', p5: 'A' } }))
      .toThrow(/bloccati/);
  });

  it('uses local search for large groups and keeps sizes valid', () => {
    const players = makePlayers(22, 9);
    const { a, b } = balanceTeams(players, { rng: seeded(1), locks: { p0: 'B' } });
    expect(a).toHaveLength(11);
    expect(b).toHaveLength(11);
    expect(b.map((p) => p.id)).toContain('p0');
  });

  it('requires at least 4 players', () => {
    expect(() => balanceTeams(makePlayers(3))).toThrow(/almeno 4/);
  });
});

describe('randomTeams', () => {
  it('splits everyone with valid sizes and locks', () => {
    const players = makePlayers(11, 2);
    const { a, b } = randomTeams(players, { rng: seeded(4), locks: { p3: 'A' } });
    expect(new Set([...a, ...b].map((p) => p.id)).size).toBe(11);
    expect(Math.abs(a.length - b.length)).toBe(1);
    expect(a.map((p) => p.id)).toContain('p3');
  });

  it('with an odd group picks a size compatible with the locks', () => {
    const players = makePlayers(5, 6);
    const locks = { p0: 'A', p1: 'A', p2: 'A' };
    for (let seed = 1; seed <= 20; seed += 1) {
      const { a, b } = randomTeams(players, { rng: seeded(seed), locks });
      expect(a).toHaveLength(3);
      expect(b).toHaveLength(2);
    }
  });
});

describe('assignSlots', () => {
  it('puts each player where he fits best', () => {
    const def = toPlayer({ id: 'def', preferred_role: 'DEF', attrs: attrs({ defending: 95, physical: 90, shooting: 20 }) });
    const fwd = toPlayer({ id: 'fwd', preferred_role: 'FWD', attrs: attrs({ shooting: 95, dribbling: 90, defending: 20 }) });
    const keeper = toPlayer({ id: 'gk', preferred_role: 'MID', attrs: attrs({ gk_reflexes: 95, gk_positioning: 95, gk_handling: 95, gk_diving: 95, gk_kicking: 95 }) });
    const slots = assignSlots([fwd, keeper, def], '1-1');
    expect(slots.map((p) => p.id)).toEqual(['gk', 'def', 'fwd']);
  });

  it('rejects a formation that does not match the team size', () => {
    expect(() => assignSlots(makePlayers(4), '2-2')).toThrow(/modulo/);
  });
});
