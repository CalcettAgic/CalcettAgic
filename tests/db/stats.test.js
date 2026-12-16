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

const vote = (caller, id, ratings, mvp = null, intensity = null, fun = null) =>
  rpc(db, caller, `select public.submit_ratings($1, $2::jsonb, $3, $4, $5)`, [id, JSON.stringify(ratings), mvp, intensity, fun]);

async function playedMatch() {
  const { id } = await createMatch(db, organizer, { playersPerTeam: 3 });
  const players = [];
  for (let i = 0; i < 6; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({ player_id: p, team: i < 3 ? 'A' : 'B', slot: i % 3, gk_order: (i % 3) + 1 }));
  await rpc(db, organizer, `select public.save_teams($1, '2', '2', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, a: players.slice(0, 3), b: players.slice(3), all: players };
}

const result = async (id, a, b, stats) => {
  const v = (await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id])).rows[0].v;
  await rpc(db, organizer, `select public.set_match_result($1, $2::timestamptz, $3, $4, $5::jsonb)`, [id, v, a, b, JSON.stringify(stats)]);
};

const ballot = (voter, all, value) => all.filter((p) => p !== voter).map((p) => ({ player_id: p, overall: value }));

async function finishedMatch({ score = [3, 1], value = 8, feedback = null } = {}) {
  const match = await playedMatch();
  const { id, a, b, all } = match;
  await result(id, score[0], score[1], [
    { player_id: a[0], goals: 2 }, { player_id: a[1], goals: 1 }, { player_id: b[0], goals: 1 }, { player_id: b[1], own_goals: 0 },
  ]);
  for (const voter of all) {
    await vote(voter, id, ballot(voter, all, value), voter === a[0] ? a[1] : a[0], feedback?.[0] ?? null, feedback?.[1] ?? null);
  }
  await db.query(`update public.matches set ratings_close_at = now() - interval '1 minute' where id = $1`, [id]);
  await rpc(db, a[2], `select public.finalize_match($1)`, [id]);
  return match;
}

const leaderboard = async (caller) => (await rpc(db, caller, `select public.get_leaderboard() as l`))[0].l;
const statsOf = (board, id) => board.find((p) => p.player_id === id);

describe('match quality', () => {
  it('is computed once when the match is closed, from the available components', async () => {
    const { id } = await finishedMatch({ score: [3, 1], value: 8 });
    const { rows } = await db.query(`select match_quality from public.matches where id = $1`, [id]);
    // equilibrio 13,3 + gol 15 + voti 19,4 + fair play 7,8 su peso 70 -> 79
    expect(rows[0].match_quality).toBe(79);
  });

  it('includes intensity and fun only with at least 3 answers', async () => {
    const { id } = await finishedMatch({ score: [3, 3], value: 10, feedback: [5, 5] });
    const { rows } = await db.query(`select match_quality from public.matches where id = $1`, [id]);
    expect(rows[0].match_quality).toBe(100);
  });

  it('stays empty until the match is closed', async () => {
    const { id } = await playedMatch();
    await result(id, 1, 0, []);
    const { rows } = await db.query(`select match_quality from public.matches where id = $1`, [id]);
    expect(rows[0].match_quality).toBeNull();
  });
});

describe('get_leaderboard', () => {
  it('counts "Non partecipo" only when the player answered it himself', async () => {
    const { id, a } = await playedMatch();
    // Un altro giocatore risponde "Partecipo" e poi l'organizzatore lo rimuove: non è una sua risposta.
    const other = await createUser(db);
    const { id: open } = await createMatch(db, organizer);
    await rpc(db, other, `select public.set_attendance($1, 'yes')`, [open]);
    await rpc(db, organizer, `select public.organizer_set_attendance($1, $2, 'remove')`, [open, other]);
    // Un altro ancora rifiuta di sua volontà.
    const self = await createUser(db);
    await rpc(db, self, `select public.set_attendance($1, 'no')`, [open]);
    // Disattivazione: libera i posti ma non conta come risposta.
    const disabled = await createUser(db);
    await rpc(db, disabled, `select public.set_attendance($1, 'yes')`, [open]);
    await rpc(db, admin, `select public.admin_set_member_status($1, 'disabled')`, [disabled]);

    const board = await leaderboard(organizer);
    expect(statsOf(board, other).declined).toBe(0);
    expect(statsOf(board, self).declined).toBe(1);
    expect(statsOf(board, disabled)).toBeUndefined();
    expect(id).toBeTruthy();
    expect(a).toHaveLength(3);
  });

  it('counts games, results, goals, MVPs and rating averages per player', async () => {
    const { a, b, all } = await finishedMatch({ score: [3, 1], value: 8 });
    const board = await leaderboard(organizer);
    expect(statsOf(board, a[0])).toMatchObject({ games: 1, wins: 1, draws: 0, losses: 0, goals: 2, mvps: 1 });
    expect(statsOf(board, a[1])).toMatchObject({ goals: 1, mvps: 0 });
    expect(statsOf(board, b[0])).toMatchObject({ games: 1, wins: 0, losses: 1, goals: 1, mvps: 0 });
    expect(Number(statsOf(board, b[2]).avg_rating)).toBe(8);
    expect(Number(statsOf(board, all[0]).avg_fair_play)).toBe(8);
    expect(statsOf(board, all[0]).rated_matches).toBe(1);
  });

  it('shows no rating average without enough votes and hides disabled or pending members', async () => {
    const { id, a, b } = await playedMatch();
    await result(id, 0, 0, []);
    for (const voter of [b[0], b[1]]) await vote(voter, id, ballot(voter, [...a, ...b], 7));
    const board = await leaderboard(organizer);
    expect(statsOf(board, a[0]).avg_rating).toBeNull();

    const pending = await createUser(db, { status: 'pending' });
    expect(statsOf(await leaderboard(organizer), pending)).toBeUndefined();
    await rpc(db, admin, `select public.admin_set_member_status($1, 'disabled')`, [b[2]]);
    expect(statsOf(await leaderboard(organizer), b[2])).toBeUndefined();
    await expect(leaderboard(pending)).rejects.toThrow(/membri attivi/);
  });
});

describe('assists and goalkeeper turns', () => {
  it('stores assists and goals conceded, and sums them in the leaderboard and in the player history', async () => {
    const { id, a, b } = await playedMatch();
    await result(id, 3, 1, [
      { player_id: a[0], goals: 2, assists: 1 }, { player_id: a[1], goals: 1, assists: 2, conceded: 1 },
      { player_id: a[2], conceded: 0 }, { player_id: b[0], goals: 1, assists: 1, conceded: 3 },
    ]);
    const board = await leaderboard(organizer);
    expect(statsOf(board, a[0])).toMatchObject({ goals: 2, assists: 1, conceded: 0, gk_turns: 0 });
    expect(statsOf(board, a[1])).toMatchObject({ assists: 2, conceded: 1, gk_turns: 1 });
    // Un turno in porta senza gol subiti conta come turno (porta inviolata) e non e' un dato mancante.
    expect(statsOf(board, a[2])).toMatchObject({ assists: 0, conceded: 0, gk_turns: 1 });
    expect(statsOf(board, b[0])).toMatchObject({ assists: 1, conceded: 3, gk_turns: 1 });
    expect(statsOf(board, b[1])).toMatchObject({ gk_turns: 0, conceded: 0 });

    const history = (await rpc(db, organizer, `select public.get_player_history($1) as h`, [a[1]]))[0].h;
    expect(history.find((r) => r.match_id === id)).toMatchObject({ assists: 2, conceded: 1 });
    const other = (await rpc(db, organizer, `select public.get_player_history($1) as h`, [b[1]]))[0].h;
    expect(other.find((r) => r.match_id === id)).toMatchObject({ assists: 0, conceded: null });
  });

  it('refuses assists above the team goals and goals conceded above the opponent goals', async () => {
    const { id, a, b } = await playedMatch();
    await expect(result(id, 1, 0, [{ player_id: a[0], assists: 1 }, { player_id: a[1], assists: 1 }])).rejects.toThrow(/assist superano/);
    await expect(result(id, 1, 0, [{ player_id: b[0], assists: 1 }])).rejects.toThrow(/assist superano/);
    await expect(result(id, 1, 2, [{ player_id: a[0], conceded: 2 }, { player_id: a[1], conceded: 1 }])).rejects.toThrow(/gol subiti/);
    await expect(result(id, 1, 0, [{ player_id: a[0], assists: 51 }])).rejects.toThrow(/non validi/);
    await expect(result(id, 1, 0, [{ player_id: a[0], conceded: -1 }])).rejects.toThrow(/non validi/);
    await result(id, 2, 1, [{ player_id: a[0], assists: 2, conceded: 1 }, { player_id: b[0], conceded: 2 }]);
  });

  it('keeps the old payload working: goals and own goals only, with nothing recorded for goalkeepers', async () => {
    const { id, a } = await playedMatch();
    await result(id, 2, 0, [{ player_id: a[0], goals: 2, own_goals: 0 }]);
    const rows = (await db.query(`select goals, assists, conceded from public.match_player_stats where match_id = $1`, [id])).rows;
    expect(rows).toEqual([{ goals: 2, assists: 0, conceded: null }]);
  });
});

describe('get_attribute_extremes', () => {
  it('returns the first and last snapshot of each active player', async () => {
    const player = await createUser(db);
    const attrs = { pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, stamina: 60, vision: 60,
      gk_reflexes: 50, gk_positioning: 50, gk_handling: 50, gk_diving: 50, gk_kicking: 50, skill_moves: 3, weak_foot: 3 };
    const set = (a) => rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [player, JSON.stringify(a)]);
    await set(attrs);
    await set({ ...attrs, passing: 70 });
    await set({ ...attrs, passing: 80 });
    const rows = (await rpc(db, organizer, `select public.get_attribute_extremes() as e`))[0].e;
    const mine = rows.find((r) => r.player_id === player);
    expect(Number(mine.first.passing)).toBe(60);
    expect(Number(mine.last.passing)).toBe(80);
    const pending = await createUser(db, { status: 'pending' });
    await expect(rpc(db, pending, `select public.get_attribute_extremes()`)).rejects.toThrow(/membri attivi/);
  });
});

describe('get_player_history', () => {
  it('lists the matches of a player with goals, MVP and rating', async () => {
    const { id, a } = await finishedMatch({ score: [3, 1], value: 9 });
    const rows = (await rpc(db, organizer, `select public.get_player_history($1) as h`, [a[0]]))[0].h;
    const entry = rows.find((r) => r.match_id === id);
    expect(entry).toMatchObject({ team: 'A', score_a: 3, score_b: 1, goals: 2, own_goals: 0, mvp: true });
    expect(Number(entry.rating)).toBe(9);
  });

  it('hides ratings until the match is closed', async () => {
    const { id, a, b } = await playedMatch();
    await result(id, 1, 1, []);
    for (const voter of [b[0], b[1], b[2]]) await vote(voter, id, ballot(voter, [...a, ...b], 9));
    const rows = (await rpc(db, organizer, `select public.get_player_history($1) as h`, [a[0]]))[0].h;
    expect(rows.find((r) => r.match_id === id).rating).toBeNull();
  });
});
