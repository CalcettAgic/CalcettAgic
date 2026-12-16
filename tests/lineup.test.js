import { describe, expect, it } from 'vitest';
import { confirmedPlayers, savedLineup, toAssignments } from '../src/lib/lineup.js';

const player = (id) => ({ id, full_name: `Player ${id}`, nickname: null, preferred_role: 'MID', secondary_roles: [] });

function match(teams, overrides = {}) {
  return {
    formation_a: '1',
    formation_b: '1',
    attendances: ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      player_id: id, status: id === 'e' ? 'waitlist' : 'confirmed', player: player(id),
    })),
    match_teams: teams,
    ...overrides,
  };
}

const TEAMS = [
  { player_id: 'b', team: 'A', slot: 1, gk_order: 1 }, { player_id: 'a', team: 'A', slot: 0, gk_order: 2 },
  { player_id: 'c', team: 'B', slot: 0, gk_order: 1 }, { player_id: 'd', team: 'B', slot: 1, gk_order: 2 },
];

describe('lineup', () => {
  it('uses only confirmed players', () => {
    expect(confirmedPlayers(match([])).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('gives a guest the level picked by who added him, instead of attributes he does not have', () => {
    const m = match([]);
    m.attendances[3] = { player_id: 'd', status: 'confirmed', player: { ...player('d'), is_guest: true, guest_skill: 10 } };
    const [, , , guest] = confirmedPlayers(m, { d: { pace: 99 } });
    expect(guest).toMatchObject({ isGuest: true, rated: true, overall: 80 });
    expect(confirmedPlayers(m)[0]).toMatchObject({ isGuest: false, rated: false });
  });

  it('keeps players whose profile is no longer visible, with a placeholder name', () => {
    const m = match(TEAMS);
    m.attendances[0] = { player_id: 'a', status: 'confirmed', player: null };
    const players = confirmedPlayers(m);
    expect(players.find((p) => p.id === 'a').name).toBe('Ex membro');
    expect(savedLineup(m, players).a.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('restores saved teams ordered by slot', () => {
    const m = match(TEAMS);
    const lineup = savedLineup(m, confirmedPlayers(m));
    expect(lineup.a.map((p) => p.id)).toEqual(['a', 'b']);
    expect(lineup.b.map((p) => p.id)).toEqual(['c', 'd']);
    expect(lineup.rotationA).toEqual(['b', 'a']);
    expect(toAssignments(lineup.a, lineup.b, lineup.rotationA, lineup.rotationB)).toEqual([
      { player_id: 'a', team: 'A', slot: 0, gk_order: 2 }, { player_id: 'b', team: 'A', slot: 1, gk_order: 1 },
      { player_id: 'c', team: 'B', slot: 0, gk_order: 1 }, { player_id: 'd', team: 'B', slot: 1, gk_order: 2 },
    ]);
  });

  it('treats teams as stale when confirmed players or formations no longer match', () => {
    const newcomer = match(TEAMS, {
      attendances: [...match(TEAMS).attendances.slice(0, 4), { player_id: 'e', status: 'confirmed', player: player('e') }],
    });
    expect(savedLineup(newcomer, confirmedPlayers(newcomer))).toBeNull();
    const wrongFormation = match(TEAMS, { formation_a: '2' });
    expect(savedLineup(wrongFormation, confirmedPlayers(wrongFormation))).toBeNull();
    expect(savedLineup(match([]), confirmedPlayers(match([])))).toBeNull();
  });
});
