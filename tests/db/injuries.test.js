import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let organizer;
let viewer;
let players;

beforeAll(async () => {
  db = await createDb();
  const admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
  viewer = await createUser(db, { status: 'pending' });
  await rpc(db, admin, `select public.admin_set_viewer($1)`, [viewer]);
  players = [];
  for (let i = 0; i < 6; i += 1) players.push(await createUser(db, { name: `Giocatore ${i + 1}` }));
});

// Partita 2 contro 2 con le squadre salvate, iniziata `hoursAgo` ore fa.
async function playedMatch(four, hoursAgo) {
  const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
  for (const u of four) await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
  const assignments = four.map((p, i) => ({ player_id: p, team: i < 2 ? 'A' : 'B', slot: i % 2, gk_order: (i % 2) + 1 }));
  await rpc(db, organizer, `select public.save_teams($1, '1', '1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - make_interval(hours => $2), ends_at = now() - make_interval(hours => $2) + interval '1 hour',
                  rsvp_deadline = now() - make_interval(hours => $2 + 2) where id = $1`, [id, hoursAgo]);
  return id;
}

const setResult = async (id, a, b, stats = []) => {
  const { rows } = await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id]);
  return rpc(db, organizer, `select public.set_match_result($1, $2::timestamptz, $3, $4, $5::jsonb)`, [id, rows[0].v, a, b, JSON.stringify(stats)]);
};
const injured = async (caller = organizer) => (await rpc(db, caller, `select public.get_injured_players() as l`))[0].l;
const flag = async (matchId, playerId) => (await db.query(`select injured from public.match_player_stats where match_id = $1 and player_id = $2`, [matchId, playerId])).rows[0]?.injured;

describe('injuries', () => {
  it('saves who got hurt together with the result, even without goals, only for players in a team', async () => {
    const id = await playedMatch(players.slice(0, 4), 40);
    const outsider = players[5];
    await expect(setResult(id, 1, 0, [{ player_id: outsider, injured: true }])).rejects.toThrow(/Marcatori non validi/);
    await setResult(id, 1, 0, [{ player_id: players[0], goals: 1, injured: true }, { player_id: players[1], injured: true }, { player_id: players[2], assists: 0 }]);
    expect(await flag(id, players[0])).toBe(true);
    expect(await flag(id, players[1])).toBe(true);
    expect(await flag(id, players[2])).toBeUndefined();
    expect(await flag(id, players[3])).toBeUndefined();

    // Correggendo il risultato si può togliere.
    await setResult(id, 1, 0, [{ player_id: players[0], goals: 1 }]);
    expect(await flag(id, players[0])).toBe(false);
    expect(await flag(id, players[1])).toBeUndefined();
  });

  it('keeps a player injured until he plays again, and a missed match does not clear it', async () => {
    const p = players;
    const first = await playedMatch([p[0], p[1], p[2], p[3]], 30);
    await setResult(first, 2, 1, [{ player_id: p[0], goals: 1, injured: true }, { player_id: p[2], injured: true }]);
    expect((await injured()).sort()).toEqual([p[0], p[2]].sort());

    // p0 non gioca la partita dopo: resta infortunato; p2 torna e non è segnato: guarito.
    const second = await playedMatch([p[1], p[2], p[3], p[4]], 20);
    await setResult(second, 0, 0);
    expect(await injured()).toEqual([p[0]]);

    // Una partita senza risultato non conta.
    await playedMatch([p[0], p[1], p[2], p[3]], 10);
    expect(await injured()).toEqual([p[0]]);

    const third = await playedMatch([p[0], p[1], p[2], p[3]], 5);
    await setResult(third, 1, 1);
    expect(await injured()).toEqual([]);
  });

  it('can be read by every member including a viewer, never by someone who is only pending', async () => {
    const pending = await createUser(db, { status: 'pending' });
    expect(Array.isArray(await injured(viewer))).toBe(true);
    await expect(injured(pending)).rejects.toThrow(/membri attivi/);
  });
});
