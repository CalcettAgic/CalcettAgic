import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

const ATTRS = {
  pace: 70, shooting: 65, passing: 72, dribbling: 68, defending: 55, physical: 60, stamina: 75, vision: 70,
  gk_reflexes: 40, gk_positioning: 35, gk_handling: 38, gk_diving: 30, gk_kicking: 50,
  skill_moves: 3, weak_foot: 2,
};

let db;
let admin;
let organizer;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
});

const setAttrs = (caller, player, attrs) =>
  rpc(db, caller, `select public.admin_set_attributes($1, $2::jsonb)`, [player, JSON.stringify(attrs)]);

const saveTeams = (caller, matchId, fa, fb, assignments) =>
  rpc(db, caller, `select public.save_teams($1, $2, $3, $4::jsonb)`, [matchId, fa, fb, JSON.stringify(assignments)]);

async function fullMatch(playersPerTeam) {
  const { id } = await createMatch(db, organizer, { playersPerTeam });
  const players = [];
  for (let i = 0; i < playersPerTeam * 2; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  return { id, players };
}

const split = (players, size) => players.map((p, i) => ({
  player_id: p, team: i < size ? 'A' : 'B', slot: i < size ? i : i - size, gk_order: (i < size ? i : i - size) + 1,
}));

describe('admin_set_attributes', () => {
  it('only admins can set attributes; values are validated and history is kept', async () => {
    const player = await createUser(db);
    await expect(setAttrs(organizer, player, ATTRS)).rejects.toThrow(/riservata agli admin/);
    await expect(setAttrs(admin, player, { ...ATTRS, pace: 100 })).rejects.toThrow(/tra 1 e 99/);
    const { gk_kicking: _omit, ...missing } = ATTRS;
    await expect(setAttrs(admin, player, missing)).rejects.toThrow(/gk_kicking/);

    await setAttrs(admin, player, ATTRS);
    await setAttrs(admin, player, { ...ATTRS, pace: 71.26 });
    const rows = await rpc(db, organizer, `select pace::float as pace from public.player_attributes where player_id = $1`, [player]);
    expect(rows[0].pace).toBe(71.3);
    const history = await rpc(db, organizer, `select count(*)::int as n from public.attribute_history where player_id = $1`, [player]);
    expect(history[0].n).toBe(2);
  });

  it('validates skill and weak foot stars', async () => {
    const player = await createUser(db);
    await expect(setAttrs(admin, player, { ...ATTRS, skill_moves: 6 })).rejects.toThrow(/stelle/);
    await expect(setAttrs(admin, player, { ...ATTRS, weak_foot: 2.5 })).rejects.toThrow(/stelle/);
    await setAttrs(admin, player, { ...ATTRS, skill_moves: 5, weak_foot: 1 });
    const rows = await rpc(db, organizer, `select skill_moves, weak_foot from public.player_attributes where player_id = $1`, [player]);
    expect(rows[0]).toEqual({ skill_moves: 5, weak_foot: 1 });
  });

  it('attributes are read-only for clients and hidden from pending users', async () => {
    const player = await createUser(db);
    await setAttrs(admin, player, ATTRS);
    await expect(rpc(db, player, `update public.player_attributes set pace = 99 where player_id = $1`, [player]))
      .rejects.toThrow(/permission denied/);
    const pending = await createUser(db, { status: 'pending' });
    expect(await rpc(db, pending, `select * from public.player_attributes`)).toEqual([]);
  });
});

describe('save_teams', () => {
  it('saves valid teams for organizer and admin only', async () => {
    const { id, players } = await fullMatch(3);
    const stranger = await createUser(db);
    await expect(saveTeams(stranger, id, '2', '1-1', split(players, 3))).rejects.toThrow(/organizzatore o un admin/);
    await saveTeams(organizer, id, '2', '1-1', split(players, 3));
    await saveTeams(admin, id, '1-1', '2', split(players, 3));
    const rows = await rpc(db, organizer, `select count(*)::int as n from public.match_teams where match_id = $1`, [id]);
    expect(rows[0].n).toBe(6);
    const m = await rpc(db, organizer, `select formation_a, formation_b from public.matches where id = $1`, [id]);
    expect(m[0]).toEqual({ formation_a: '1-1', formation_b: '2' });
  });

  it('rejects missing, extra, duplicated or misplaced players and wrong formations', async () => {
    const { id, players } = await fullMatch(3);
    const ok = split(players, 3);
    await expect(saveTeams(organizer, id, '2', '2', ok.slice(0, 5))).rejects.toThrow(/Tutti i confermati|differenza/);
    const outsider = await createUser(db);
    await expect(saveTeams(organizer, id, '2', '2', [...ok, { player_id: outsider, team: 'B', slot: 3, gk_order: 4 }]))
      .rejects.toThrow(/non confermati/);
    await expect(saveTeams(organizer, id, '2', '1-1', [...ok.slice(0, 5), { ...ok[0], team: 'B', slot: 2 }]))
      .rejects.toThrow(/più volte/);
    await expect(saveTeams(organizer, id, '3', '2', ok)).rejects.toThrow(/modulo non corrisponde/i);
    await expect(saveTeams(organizer, id, '2-x', '2', ok)).rejects.toThrow(/Modulo non valido/);
    const badSlot = ok.map((a, i) => (i === 1 ? { ...a, slot: 0 } : a));
    await expect(saveTeams(organizer, id, '2', '2', badSlot)).rejects.toThrow(/Posizioni non valide/);
    const badTurn = ok.map((a, i) => (i === 1 ? { ...a, gk_order: 1 } : a));
    await expect(saveTeams(organizer, id, '2', '2', badTurn)).rejects.toThrow(/Turni in porta/);
    const noTurn = ok.map(({ gk_order: _g, ...a }) => a);
    await expect(saveTeams(organizer, id, '2', '2', noTurn)).rejects.toThrow(/turno in porta/);
  });

  it('stores the goalkeeper rotation order; the first turn belongs to the player in goal', async () => {
    const { id, players } = await fullMatch(3);
    const teams = split(players, 3).map((a) => (a.team === 'A' && a.slot > 0 ? { ...a, gk_order: 4 - a.slot } : a));
    await saveTeams(organizer, id, '2', '2', teams);
    const rows = await rpc(db, organizer,
      `select player_id from public.match_teams where match_id = $1 and team = 'A' order by gk_order`, [id]);
    expect(rows.map((r) => r.player_id)).toEqual([players[0], players[2], players[1]]);

    const wrongFirst = split(players, 3).map((a) => (a.team === 'A' ? { ...a, gk_order: a.slot === 0 ? 2 : a.slot === 1 ? 1 : 3 } : a));
    await expect(saveTeams(organizer, id, '2', '2', wrongFirst)).rejects.toThrow(/Turni in porta/);
  });

  it('a player leaving the confirmed list is removed from the teams', async () => {
    const { id, players } = await fullMatch(2);
    await saveTeams(organizer, id, '1', '1', split(players, 2));
    await rpc(db, players[0], `select public.set_attendance($1, 'no')`, [id]);
    const rows = await rpc(db, organizer, `select player_id from public.match_teams where match_id = $1`, [id]);
    expect(rows.map((r) => r.player_id)).not.toContain(players[0]);
    expect(rows).toHaveLength(3);
  });
});
