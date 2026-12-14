import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

const BASE = {
  pace: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60, physical: 60, stamina: 60, vision: 60,
  gk_reflexes: 50, gk_positioning: 50, gk_handling: 50, gk_diving: 50, gk_kicking: 50, skill_moves: 3, weak_foot: 3,
};

let db;
let admin;
let organizer;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
});

// Partita 3 vs 3 con squadre salvate, già iniziata.
async function playedMatch(formation = '2') {
  const { id } = await createMatch(db, organizer, { playersPerTeam: 3 });
  const players = [];
  for (let i = 0; i < 6; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({
    player_id: p, team: i < 3 ? 'A' : 'B', slot: i % 3, gk_order: (i % 3) + 1,
  }));
  await rpc(db, organizer, `select public.save_teams($1, $3, $3, $2::jsonb)`, [id, JSON.stringify(assignments), formation]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, a: players.slice(0, 3), b: players.slice(3), all: players };
}

const teamsVersion = async (id) =>
  (await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id])).rows[0].v;

const setResult = async (caller, id, a, b, stats = [], version) =>
  rpc(db, caller, `select public.set_match_result($1, $2::timestamptz, $3, $4, $5::jsonb)`,
    [id, version === undefined ? await teamsVersion(id) : version, a, b, JSON.stringify(stats)]);

const vote = (caller, id, ratings, mvp = null, intensity = null, fun = null) =>
  rpc(db, caller, `select public.submit_ratings($1, $2::jsonb, $3, $4, $5)`, [id, JSON.stringify(ratings), mvp, intensity, fun]);

// Scheda completa: voto generale a tutti gli altri; i sotto-voti restano vuoti (= generale).
const ballot = (voter, all, valueOf) => all.filter((p) => p !== voter).map((p) => ({ player_id: p, overall: valueOf(p) }));

const closeVoting = (id) =>
  db.query(`update public.matches set ratings_close_at = now() - interval '1 minute' where id = $1`, [id]);

const summary = async (caller, id) => (await rpc(db, caller, `select public.get_match_summary($1) as s`, [id]))[0].s;

describe('set_match_result', () => {
  it('requires a started match with saved teams, by organizer or admin', async () => {
    const { id: future } = await createMatch(db, organizer);
    await expect(setResult(organizer, future, 1, 0)).rejects.toThrow(/non è ancora iniziata/);

    const { id, a, b } = await playedMatch();
    await expect(setResult(a[0], id, 1, 0)).rejects.toThrow(/organizzatore o un admin/);
    await setResult(organizer, id, 3, 2, [{ player_id: a[0], goals: 2 }, { player_id: b[0], own_goals: 1 }, { player_id: b[1], goals: 2 }]);
    const { rows } = await db.query(`select score_a, score_b, ratings_close_at > now() as open from public.matches where id = $1`, [id]);
    expect(rows[0]).toEqual({ score_a: 3, score_b: 2, open: true });
    await setResult(admin, id, 4, 2, [{ player_id: a[0], goals: 3 }]);
  });

  it('rejects a form opened before the teams changed', async () => {
    const { id } = await playedMatch();
    await expect(setResult(organizer, id, 1, 0, [], '2000-01-01T00:00:00Z')).rejects.toThrow(/squadre sono state modificate/);
  });

  it('rejects scorers outside the teams or more goals than the score', async () => {
    const { id, a } = await playedMatch();
    const outsider = await createUser(db);
    await expect(setResult(organizer, id, 1, 0, [{ player_id: outsider, goals: 1 }])).rejects.toThrow(/Marcatori non validi/);
    await expect(setResult(organizer, id, 1, 0, [{ player_id: a[0], goals: 2 }])).rejects.toThrow(/superano/);
  });

  it('locks teams and attendance after the result', async () => {
    const { id, a } = await playedMatch();
    await setResult(organizer, id, 1, 1);
    await expect(rpc(db, organizer, `select public.organizer_set_attendance($1, $2, 'remove')`, [id, a[0]]))
      .rejects.toThrow(/bloccate/);
  });
});

describe('submit_ratings', () => {
  it('only players can vote, everyone else must be rated, never themselves, only while open', async () => {
    const { id, a, b, all } = await playedMatch();
    const full = ballot(a[0], all, () => 7);
    await expect(vote(a[0], id, full)).rejects.toThrow(/non sono aperte/);
    await setResult(organizer, id, 2, 1);

    const outsider = await createUser(db);
    await expect(vote(outsider, id, full)).rejects.toThrow(/chi ha giocato/);
    await expect(vote(a[0], id, full.slice(1))).rejects.toThrow(/tutti gli altri/);
    await expect(vote(a[0], id, [...full.slice(1), { player_id: a[0], overall: 10 }])).rejects.toThrow(/Voti non validi/);
    await expect(vote(a[0], id, full.map((r, i) => (i ? r : { ...r, overall: 11 })))).rejects.toThrow(/Voti non validi/);
    await expect(vote(a[0], id, full, a[0])).rejects.toThrow(/MVP non valido/);

    await vote(a[0], id, full.map((r) => (r.player_id === b[0] ? { ...r, technique: 9 } : r)), b[0], 4, 5);
    await vote(a[0], id, ballot(a[0], all, () => 6), null);
    const mine = await rpc(db, a[0], `select ratee_id, overall, technique from public.ratings where match_id = $1 and ratee_id = $2`, [id, b[0]]);
    expect(mine).toEqual([{ ratee_id: b[0], overall: 6, technique: null }]);
    expect(await rpc(db, a[0], `select * from public.mvp_votes where match_id = $1`, [id])).toEqual([]);

    await closeVoting(id);
    await expect(vote(a[0], id, full)).rejects.toThrow(/non sono aperte/);
  });

  it('single ratings stay private: no table access, no per-player numbers while voting is open', async () => {
    const { id, a, b, all } = await playedMatch();
    await setResult(organizer, id, 0, 0);
    for (const voter of [a[0], a[1], a[2]]) await vote(voter, id, ballot(voter, all, () => 8));
    expect(await rpc(db, b[0], `select * from public.ratings where match_id = $1`, [id])).toEqual([]);
    expect(await rpc(db, admin, `select * from public.ratings where match_id = $1`, [id])).toEqual([]);

    const open = await summary(b[1], id);
    expect(open).toMatchObject({ closed: false, voters: 3, roster: 6, players: [] });
    expect(open.feedback.intensity).toBeNull();

    await closeVoting(id);
    await rpc(db, b[1], `select public.finalize_match($1)`, [id]);
    const closed = await summary(b[1], id);
    expect(Number(closed.players.find((p) => p.player_id === b[0]).overall)).toBe(8);
    expect(closed.players.find((p) => p.player_id === a[0]).overall).toBeNull();
  });
});

describe('finalize_match', () => {
  it('updates attributes with capped, shrunk deltas and elects the MVP once', async () => {
    const { id, a, b, all } = await playedMatch();
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, id, 5, 1);
    await expect(rpc(db, a[0], `select public.finalize_match($1)`, [id])).rejects.toThrow(/non sono ancora chiuse/);

    // b[0] riceve 10 da tutti e 5: media prudente (50+30)/10 = 8 -> +2 (limite).
    // Gli altri ricevono 6: nessun cambio.
    for (const voter of all) {
      await vote(voter, id, ballot(voter, all, (p) => (p === b[0] ? 10 : 6)), voter === b[0] ? a[1] : b[0]);
    }

    await closeVoting(id);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);

    const attrs = async (p) => (await db.query(
      `select shooting::float, vision::float, pace::float from public.player_attributes where player_id = $1`, [p])).rows[0];
    expect(await attrs(b[0])).toEqual({ shooting: 62, vision: 62, pace: 60 });
    expect(await attrs(a[0])).toEqual({ shooting: 60, vision: 60, pace: 60 });

    const { rows } = await db.query(`select mvp_id, finalized_at is not null as closed from public.matches where id = $1`, [id]);
    expect(rows[0]).toEqual({ mvp_id: b[0], closed: true });
    const history = await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [id]);
    expect(history.rows[0].n).toBe(6);
    await expect(setResult(organizer, id, 1, 1)).rejects.toThrow(/chiusa/);
  });

  it('goals scored and conceded move shooting and defending by position once 3 players have voted', async () => {
    const { id, a, b, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    // Slot 0 = porta, slot 1 = difensore, slot 2 = attaccante. A vince 4-0 e il suo attaccante ne fa 3.
    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }, { player_id: a[1], goals: 1, own_goals: 0 }]);
    // Voti tutti 6: i voti non spostano nulla, restano solo gol e gol subiti.
    for (const voter of all) await vote(voter, id, ballot(voter, all, () => 6));
    await closeVoting(id);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);

    const attrs = async (p) => (await db.query(
      `select shooting::float, dribbling::float, defending::float from public.player_attributes where player_id = $1`, [p])).rows[0];
    // Attaccante: tiro +1 (limite), dribbling +0.3, difesa +0.07 (peso 0.1) -> 60.1.
    expect(await attrs(a[2])).toEqual({ shooting: 61, dribbling: 60.3, defending: 60.1 });
    // Difensore: porta inviolata e 4 gol di media 2: (2 - 0) * 0.2 + 0.3 = 0.7; 1 gol su 0.15 previsti: tiro +0.425.
    expect(await attrs(a[1])).toEqual({ shooting: 60.4, dribbling: 60.1, defending: 60.7 });
    // Difensore avversario: subisce 4 contro una media di 2 -> -0.4.
    expect(await attrs(b[1])).toEqual({ shooting: 60, dribbling: 60, defending: 59.6 });
    // Portieri di partenza: niente bonus.
    expect(await attrs(a[0])).toEqual({ shooting: 60, dribbling: 60, defending: 60 });
  });

  it('goals alone (fewer than 3 voters) change nothing, and the result is frozen once voting closes', async () => {
    const { id, a, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, id, 9, 0, [{ player_id: a[2], goals: 9, own_goals: 0 }]);
    await vote(a[0], id, ballot(a[0], all, () => 6));
    await vote(a[1], id, ballot(a[1], all, () => 6));
    await closeVoting(id);
    await expect(setResult(organizer, id, 0, 9)).rejects.toThrow(/votazioni sono chiuse/);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);

    const { rows } = await db.query(
      `select shooting::float as s, defending::float as d from public.player_attributes where player_id = $1`, [a[2]]);
    expect(rows[0]).toEqual({ s: 60, d: 60 });
    // 2 soli votanti: nessuno ha 3 voti, quindi nessuna riga di storia.
    const history = await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [id]);
    expect(history.rows[0].n).toBe(0);
  });

  it('a perfect MVP tie elects nobody', async () => {
    const { id, a, b, all } = await playedMatch();
    await setResult(organizer, id, 1, 1);
    await vote(a[0], id, ballot(a[0], all, () => 7), b[0]);
    await vote(b[0], id, ballot(b[0], all, () => 7), a[0]);
    await closeVoting(id);
    await rpc(db, a[1], `select public.finalize_match($1)`, [id]);
    const { rows } = await db.query(`select mvp_id from public.matches where id = $1`, [id]);
    expect(rows[0].mvp_id).toBeNull();
  });
});
