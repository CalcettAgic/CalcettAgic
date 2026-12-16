import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let organizer;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
});

const addGuest = (caller, matchId, name = 'Mario Esterno', role = 'DEF', secondary = [], skill = 6) =>
  rpc(db, caller, `select public.add_match_guest($1, $2, $3, $4::public.player_role[], $5) as id`,
    [matchId, name, role, `{${secondary.join(',')}}`, skill])
    .then((rows) => rows[0].id);
const profileOf = async (id) => (await db.query(
  `select full_name, status, app_role, is_guest, guest_skill, preferred_role, secondary_roles, guest_match_id from public.profiles where id = $1`, [id])).rows[0];
const confirmed = async (matchId) => (await db.query(
  `select player_id from public.attendances where match_id = $1 and status = 'confirmed'`, [matchId])).rows.map((r) => r.player_id);
const teamsVersion = async (id) => (await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id])).rows[0].v;
const vote = (caller, id, ratings, mvp = null) =>
  rpc(db, caller, `select public.submit_ratings($1, $2::jsonb, $3, null, null)`, [id, JSON.stringify(ratings), mvp]);

// Partita 2 contro 2: tre colleghi e un esterno, squadre salvate, gia' iniziata.
async function matchWithGuest() {
  const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
  const players = [];
  for (let i = 0; i < 3; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const guest = await addGuest(organizer, id);
  const everyone = [...players, guest];
  const assignments = everyone.map((p, i) => ({ player_id: p, team: i < 2 ? 'A' : 'B', slot: i % 2, gk_order: (i % 2) + 1 }));
  await rpc(db, organizer, `select public.save_teams($1, '1', '1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, players, guest };
}

const setResult = async (id, a, b, stats = []) => rpc(db, organizer, `select public.set_match_result($1, $2::timestamptz, $3, $4, $5::jsonb)`,
  [id, await teamsVersion(id), a, b, JSON.stringify(stats)]);

describe('adding, editing and removing a guest', () => {
  it('lets the organizer or an admin add a guest who takes a seat; colleagues can read the name, nobody sees an active member', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 3 });
    const guest = await addGuest(organizer, id, '  Luca Esterno ', 'MID', ['DEF', 'MID', 'FWD'], 7);
    expect(await profileOf(guest)).toEqual({
      full_name: 'Luca Esterno', status: 'disabled', app_role: 'user', is_guest: true, guest_skill: 7, preferred_role: 'MID',
      secondary_roles: '{DEF,FWD}', guest_match_id: id,
    });
    expect(await confirmed(id)).toContain(guest);
    await addGuest(admin, id, 'Anna Esterna');

    const colleague = await createUser(db);
    expect((await rpc(db, colleague, `select full_name from public.profiles where id = $1`, [guest]))[0].full_name).toBe('Luca Esterno');
    const active = await db.query(`select id from public.profiles where status = 'active' and id = $1`, [guest]);
    expect(active.rows).toEqual([]);
  });

  it('refuses people who do not manage the match, bad data, a full match and too many guests', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const colleague = await createUser(db);
    await expect(addGuest(colleague, id)).rejects.toThrow(/organizzatore o un admin/);
    await expect(addGuest(organizer, id, 'X')).rejects.toThrow(/tra 2 e 100/);
    await expect(addGuest(organizer, id, 'Mario Esterno', 'DEF', [], 0)).rejects.toThrow(/da 1 a 10/);
    await expect(addGuest(organizer, id, 'Mario Esterno', 'DEF', [], 11)).rejects.toThrow(/da 1 a 10/);
    for (let i = 0; i < 4; i += 1) await addGuest(organizer, id, `Esterno ${i + 1}`);
    await expect(addGuest(organizer, id)).rejects.toThrow(/Partita piena/);

    const { id: big } = await createMatch(db, organizer, { playersPerTeam: 11 });
    for (let i = 0; i < 8; i += 1) await addGuest(organizer, big, `Ospite ${i + 1}`);
    await expect(addGuest(organizer, big)).rejects.toThrow(/massimo 8/);
  });

  it('edits and removes a guest before the result, and frees the seat', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const guest = await addGuest(organizer, id);
    await rpc(db, admin, `select public.update_match_guest($1, 'Mario Rossi Esterno', 'FWD', '{}'::public.player_role[], 9)`, [guest]);
    expect(await profileOf(guest)).toMatchObject({ full_name: 'Mario Rossi Esterno', preferred_role: 'FWD', guest_skill: 9 });
    const colleague = await createUser(db);
    await expect(rpc(db, colleague, `select public.remove_match_guest($1)`, [guest])).rejects.toThrow(/organizzatore o un admin/);

    await rpc(db, organizer, `select public.remove_match_guest($1)`, [guest]);
    expect(await profileOf(guest)).toBeUndefined();
    expect(await confirmed(id)).toEqual([]);
    await expect(rpc(db, organizer, `select public.remove_match_guest($1)`, [guest])).rejects.toThrow(/non trovato/);
  });

  it('never lets a guest be turned into a member or touched with the attendance actions of players', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const guest = await addGuest(organizer, id);
    await expect(rpc(db, organizer, `select public.organizer_set_attendance($1, $2, 'remove')`, [id, guest])).rejects.toThrow(/Un esterno si toglie/);
    await expect(rpc(db, organizer, `select public.organizer_set_attendance($1, $2, 'demote')`, [id, guest])).rejects.toThrow(/Un esterno si toglie/);
    await expect(rpc(db, admin, `select public.admin_set_member_status($1, 'active')`, [guest])).rejects.toThrow();
    expect(await profileOf(guest)).toMatchObject({ status: 'disabled', is_guest: true });
  });

  it('removes the profile of a deleted account, but never touches a guest', async () => {
    const user = await createUser(db);
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const guest = await addGuest(organizer, id);
    await db.query(`delete from auth.users where id = $1`, [user]);
    expect(await profileOf(user)).toBeUndefined();
    expect(await profileOf(guest)).toBeDefined();
  });
});

describe('a match with a guest', () => {
  it('lets the guest score, be voted MVP and close the match without voting or being rated', async () => {
    const { id, players, guest } = await matchWithGuest();
    await setResult(id, 1, 3, [{ player_id: guest, goals: 2, assists: 1 }, { player_id: players[0], goals: 1 }]);

    // Il voto va dato solo ai colleghi: l'esterno non si vota ma puo' essere MVP.
    const [a1, a2, b1] = players;
    const rate = (...ids) => ids.map((p) => ({ player_id: p, overall: 7 }));
    await expect(vote(a1, id, rate(a2, b1, guest))).rejects.toThrow(/Voti non validi/);
    await expect(vote(a1, id, rate(a2))).rejects.toThrow(/tutti gli altri/);
    await vote(a1, id, rate(a2, b1), guest);
    await vote(a2, id, rate(a1, b1), guest);
    expect((await db.query(`select finalized_at from public.matches where id = $1`, [id])).rows[0].finalized_at).toBeNull();
    await vote(b1, id, rate(a1, a2), a1);

    const closed = (await db.query(`select finalized_at, mvp_id from public.matches where id = $1`, [id])).rows[0];
    expect(closed.finalized_at).not.toBeNull();
    expect(closed.mvp_id).toBe(guest);

    expect((await db.query(`select 1 from public.ratings where ratee_id = $1 or rater_id = $1`, [guest])).rows).toEqual([]);
    expect((await db.query(`select 1 from public.player_attributes where player_id = $1`, [guest])).rows).toEqual([]);
    const summary = (await rpc(db, a1, `select public.get_match_summary($1) as s`, [id]))[0].s;
    expect(summary).toMatchObject({ closed: true, voters: 3, roster: 3 });
    expect(summary.players.find((p) => p.player_id === guest)).toMatchObject({ ratings: 0, overall: null, mvp_votes: 2 });
  });

  it('keeps the guest out of the leaderboard, and freezes guests once the result is in', async () => {
    const { id, guest } = await matchWithGuest();
    await setResult(id, 0, 1, [{ player_id: guest, goals: 1 }]);
    const board = (await rpc(db, organizer, `select public.get_leaderboard() as l`))[0].l;
    expect(board.map((row) => row.player_id)).not.toContain(guest);
    await expect(addGuest(organizer, id)).rejects.toThrow(/già stato inserito/);
    await expect(rpc(db, organizer, `select public.remove_match_guest($1)`, [guest])).rejects.toThrow(/già stato inserito/);
    const { rows } = await db.query(`select goals from public.match_player_stats where match_id = $1 and player_id = $2`, [id, guest]);
    expect(rows).toEqual([{ goals: 1 }]);
  });

  it('is removed together with the match', async () => {
    const { id, guest } = await matchWithGuest();
    await db.query(`delete from public.matches where id = $1`, [id]);
    expect(await profileOf(guest)).toBeUndefined();
  });
});
