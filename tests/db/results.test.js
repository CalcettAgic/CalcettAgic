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
async function playedMatch(formation = '2', size = 3) {
  const { id } = await createMatch(db, organizer, { playersPerTeam: size });
  const players = [];
  for (let i = 0; i < size * 2; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({
    player_id: p, team: i < size ? 'A' : 'B', slot: i % size, gk_order: (i % size) + 1,
  }));
  await rpc(db, organizer, `select public.save_teams($1, $3, $3, $2::jsonb)`, [id, JSON.stringify(assignments), formation]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, a: players.slice(0, size), b: players.slice(size), all: players };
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

    // b[0] riceve 10 da tutti e 5: media prudente (50+30)/10 = 8 -> +2 base, x1.5 = +3: è già il limite per partita, il bonus non lo supera.
    // Gli altri ricevono 6: nessun cambio dai voti, solo il bonus di +0.1 per aver giocato.
    for (const voter of all) {
      await vote(voter, id, ballot(voter, all, (p) => (p === b[0] ? 10 : 6)), voter === b[0] ? a[1] : b[0]);
    }

    await closeVoting(id);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);

    const attrs = async (p) => (await db.query(
      `select shooting::float, vision::float, pace::float from public.player_attributes where player_id = $1`, [p])).rows[0];
    expect(await attrs(b[0])).toEqual({ shooting: 63, vision: 63, pace: 60 });
    expect(await attrs(a[0])).toEqual({ shooting: 60.1, vision: 60.1, pace: 60 });

    const { rows } = await db.query(`select mvp_id, finalized_at is not null as closed from public.matches where id = $1`, [id]);
    expect(rows[0]).toEqual({ mvp_id: b[0], closed: true });
    const history = await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [id]);
    expect(history.rows[0].n).toBe(6);
    await expect(setResult(organizer, id, 1, 1)).rejects.toThrow(/chiusa/);
  });

  it('goals scored and conceded always count a little, by position, and goalkeeping follows the goals conceded', async () => {
    const { id, a, b, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    // Slot 0 = porta, slot 1 = difensore, slot 2 = attaccante. A vince 4-0 e il suo attaccante ne fa 3.
    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }, { player_id: a[1], goals: 1, own_goals: 0 }]);
    // Nessun voto: restano solo gol e gol subiti, a metà peso.
    await closeVoting(id);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);

    const attrs = async (p) => (await db.query(
      `select shooting::float, passing::float, dribbling::float, vision::float, defending::float, gk_reflexes::float as gk, gk_kicking::float as kick
       from public.player_attributes where player_id = $1`, [p])).rows[0];
    // Tutti prendono +0.1 di bonus per aver giocato su tiro, passaggio, dribbling, visione e difesa.
    // Attaccante: tiro +0.5 (3 gol su 0.8 previsti), dribbling +0.15, difesa +0.035 (peso 0.1), porta +0.12 (squadra senza gol subiti).
    expect(await attrs(a[2])).toEqual({ shooting: 60.6, passing: 60.1, dribbling: 60.25, vision: 60.1, defending: 60.14, gk: 50.12, kick: 50 });
    // Difensore: (2 - 0) * 0.2 + 0.3 = 0.7 -> difesa +0.35; 1 gol su 0.15 previsti: tiro +0.21, dribbling +0.06.
    expect(await attrs(a[1])).toEqual({ shooting: 60.31, passing: 60.1, dribbling: 60.16, vision: 60.1, defending: 60.45, gk: 50.12, kick: 50 });
    // Difensore avversario: subisce 4 contro una media di 2 -> difesa -0.2, porta -0.12 (specchio del vincitore).
    expect(await attrs(b[1])).toEqual({ shooting: 60.1, passing: 60.1, dribbling: 60.1, vision: 60.1, defending: 59.9, gk: 49.88, kick: 50 });
    // Portiere di partenza: niente bonus da giocatore di movimento, ma ha comunque il suo turno in porta.
    expect(await attrs(a[0])).toEqual({ shooting: 60.1, passing: 60.1, dribbling: 60.1, vision: 60.1, defending: 60.1, gk: 50.12, kick: 50 });
  });

  it('votes stay the main driver: goals and the play bonus are added on top, and the total never passes +/-3', async () => {
    const { id, a, b, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }]);
    // Tre soli votanti danno 9 all'attaccante: ((27 + 30) / 8 - 6) * 1.5 = +1.6875 dai voti, +0.5 dai gol, +0.1 di bonus.
    for (const voter of [a[0], a[1], b[0]]) await vote(voter, id, ballot(voter, all, (p) => (p === a[2] ? 9 : 6)));
    await closeVoting(id);
    await rpc(db, b[0], `select public.finalize_match($1)`, [id]);
    const { rows } = await db.query(
      `select shooting::float as s from public.player_attributes where player_id = $1`, [a[2]]);
    expect(rows[0].s).toBe(62.29);

    // Con voti massimi la somma supera +3 e viene fermata al limite.
    const m2 = await playedMatch('1-1');
    for (const p of m2.all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, m2.id, 4, 0, [{ player_id: m2.a[2], goals: 3, own_goals: 0 }]);
    for (const voter of m2.all) await vote(voter, m2.id, ballot(voter, m2.all, (p) => (p === m2.a[2] ? 10 : 6)));
    await closeVoting(m2.id);
    await rpc(db, m2.b[0], `select public.finalize_match($1)`, [m2.id]);
    const capped = await db.query(`select shooting::float as s from public.player_attributes where player_id = $1`, [m2.a[2]]);
    expect(capped.rows[0].s).toBe(63);
  });

  it('goal effects and the play bonus have rolling caps per player, and a 0-0 does not move goalkeeping', async () => {
    const { id, a, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    // Negli ultimi 30 giorni l'attaccante ha già preso +1.4 di tiro dai gol (restano 0.1) e il difensore tutto il bonus di presenza.
    await db.query(
      `insert into public.attribute_history (player_id, attributes, reason, changes) values ($1, '{}', 'match', '{"goal_shooting": 1.4}')`,
      [a[2]]);
    await db.query(
      `insert into public.attribute_history (player_id, attributes, reason, changes) values ($1, '{}', 'match', '{"participation": 0.4}')`,
      [a[1]]);
    await db.query(
      `insert into public.attribute_history (player_id, attributes, reason, changes) values ($1, '{}', 'match', '{"participation": 0.35}')`,
      [a[0]]);
    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }]);
    await closeVoting(id);
    await rpc(db, a[0], `select public.finalize_match($1)`, [id]);
    const { rows } = await db.query(
      `select shooting::float as s, dribbling::float as d from public.player_attributes where player_id = $1`, [a[2]]);
    // Tiro: 0.1 di gol (tetto) + 0.1 di bonus; dribbling: 0.03 + 0.1.
    expect(rows[0]).toEqual({ s: 60.2, d: 60.13 });
    const noBonus = await db.query(`select passing::float as p from public.player_attributes where player_id = $1`, [a[1]]);
    expect(noBonus.rows[0].p).toBe(60);
    // Con 0.35 già presi restano 0.05 di bonus, in centesimi esatti.
    const partial = await db.query(`select passing::float as p from public.player_attributes where player_id = $1`, [a[0]]);
    expect(partial.rows[0].p).toBe(60.05);

    const zero = await playedMatch();
    for (const p of zero.all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, zero.id, 0, 0);
    await closeVoting(zero.id);
    await rpc(db, zero.a[0], `select public.finalize_match($1)`, [zero.id]);
    const gk = await db.query(
      `select gk_reflexes::float as g from public.player_attributes where player_id = any($1::uuid[])`, [zero.all]);
    expect(gk.rows.every((row) => row.g === 50)).toBe(true);
  });

  it('increases slow down for players already high, and votes have a rolling cap', async () => {
    const { id, a, b, all } = await playedMatch('1-1');
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify({ ...BASE, shooting: 90 })]);
    }
    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }]);
    for (const voter of [a[0], a[1], b[0]]) await vote(voter, id, ballot(voter, all, (p) => (p === a[2] ? 9 : 6)));
    await closeVoting(id);
    await rpc(db, b[0], `select public.finalize_match($1)`, [id]);
    // Stesso caso di prima (+1.6875 voti, +0.5 gol, +0.1 bonus) ma da 90: moltiplicato per (99 - 90) / 39.
    const high = await db.query(`select shooting::float as s from public.player_attributes where player_id = $1`, [a[2]]);
    expect(high.rows[0].s).toBe(90.53);

    // Voti già "usati": +4 nei 30 giorni precedenti, quindi i voti di questa partita non aggiungono altro (resta il bonus).
    const m2 = await playedMatch('1-1');
    for (const p of m2.all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await db.query(
      `insert into public.attribute_history (player_id, attributes, reason, changes) values ($1, '{}', 'match', '{"technique": 4}')`,
      [m2.a[2]]);
    await setResult(organizer, m2.id, 1, 1);
    for (const voter of m2.all) await vote(voter, m2.id, ballot(voter, m2.all, (p) => (p === m2.a[2] ? 10 : 6)));
    await closeVoting(m2.id);
    await rpc(db, m2.b[0], `select public.finalize_match($1)`, [m2.id]);
    const used = await db.query(`select passing::float as p from public.player_attributes where player_id = $1`, [m2.a[2]]);
    expect(used.rows[0].p).toBe(60.1);
  });

  it('a match with fewer than 6 players ignores goals, and the result is frozen once voting closes', async () => {
    const small = await playedMatch('1', 2);
    for (const p of small.all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await setResult(organizer, small.id, 9, 0, [{ player_id: small.a[1], goals: 9, own_goals: 0 }]);
    await closeVoting(small.id);
    await expect(setResult(organizer, small.id, 0, 9)).rejects.toThrow(/votazioni sono chiuse/);
    await rpc(db, small.a[0], `select public.finalize_match($1)`, [small.id]);
    const { rows } = await db.query(
      `select shooting::float as s, gk_reflexes::float as g from public.player_attributes where player_id = $1`, [small.a[1]]);
    expect(rows[0]).toEqual({ s: 60, g: 50 });
    const history = await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [small.id]);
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

  it('elects nobody when the two most voted players have the same votes, even if one has better ratings', async () => {
    const { id, a, b, all } = await playedMatch();
    await setResult(organizer, id, 3, 2);
    // a[0] e b[0] hanno due voti MVP a testa; b[0] ha i voti partita piu' alti, ma a parita' di voti non decide piu' la media.
    const rate = (voter) => ballot(voter, all, (p) => (p === b[0] ? 9 : 5));
    await vote(a[1], id, rate(a[1]), a[0]);
    await vote(b[2], id, rate(b[2]), a[0]);
    await vote(a[2], id, rate(a[2]), b[0]);
    await vote(b[1], id, rate(b[1]), b[0]);
    await closeVoting(id);
    await rpc(db, a[1], `select public.finalize_match($1)`, [id]);
    const { rows } = await db.query(`select mvp_id, finalized_at is not null as closed from public.matches where id = $1`, [id]);
    expect(rows[0]).toEqual({ mvp_id: null, closed: true });
  });

  it('still elects the player with more votes than the second one', async () => {
    const { id, a, b, all } = await playedMatch();
    await setResult(organizer, id, 3, 2);
    await vote(a[1], id, ballot(a[1], all, () => 6), a[0]);
    await vote(b[2], id, ballot(b[2], all, () => 6), a[0]);
    await vote(a[2], id, ballot(a[2], all, () => 6), b[0]);
    await closeVoting(id);
    await rpc(db, a[1], `select public.finalize_match($1)`, [id]);
    expect((await db.query(`select mvp_id from public.matches where id = $1`, [id])).rows[0].mvp_id).toBe(a[0]);
  });
});

describe('players without a base rating', () => {
  it('start from 50 when they are put in a team, and the match moves them from there, with a baseline in the history', async () => {
    const { id, a, b, all } = await playedMatch('1-1');
    // Nessuno ha una valutazione impostata da un admin: la riga nasce con il salvataggio delle squadre.
    expect((await db.query(`select count(*)::int as n from public.player_attributes where player_id = any($1::uuid[])`, [all])).rows[0].n).toBe(6);
    const baseline = await db.query(`select reason, changed_by, (attributes ->> 'shooting')::float as s from public.attribute_history where player_id = $1`, [a[2]]);
    expect(baseline.rows).toEqual([{ reason: 'baseline', changed_by: null, s: 50 }]);

    await setResult(organizer, id, 4, 0, [{ player_id: a[2], goals: 3, own_goals: 0 }]);
    for (const voter of [a[0], a[1], b[0]]) await vote(voter, id, ballot(voter, all, (p) => (p === a[2] ? 9 : 6)));
    await closeVoting(id);
    await rpc(db, b[0], `select public.finalize_match($1)`, [id]);
    const after = (await db.query(`select shooting::float as s, passing::float as p from public.player_attributes where player_id = $1`, [a[2]])).rows[0];
    expect(after.s).toBeGreaterThan(51);
    expect(after.p).toBeGreaterThan(50);

    // Riaprire la partita riporta il giocatore a 50, non da' errore per la valutazione precedente mancante.
    await rpc(db, admin, `select public.admin_reopen_match($1)`, [id]);
    expect((await db.query(`select shooting::float as s from public.player_attributes where player_id = $1`, [a[2]])).rows[0].s).toBe(50);
  });

  it('does not touch a rating an admin has already set, and is created once', async () => {
    const m = await playedMatch('1-1');
    await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [m.a[0], JSON.stringify({ ...BASE, shooting: 70 })]);
    // Salvare di nuovo le squadre rimette in squadra gli stessi giocatori: la riga e la fotografia iniziale restano com'erano.
    const assignments = m.all.map((p, i) => ({ player_id: p, team: i < 3 ? 'A' : 'B', slot: i % 3, gk_order: (i % 3) + 1 }));
    await db.query(`update public.matches set starts_at = now() + interval '2 hours', ends_at = now() + interval '3 hours',
                    rsvp_deadline = now() + interval '1 hour' where id = $1`, [m.id]);
    await rpc(db, organizer, `select public.save_teams($1, '1-1', '1-1', $2::jsonb)`, [m.id, JSON.stringify(assignments)]);
    expect((await db.query(`select shooting::float as s from public.player_attributes where player_id = $1`, [m.a[0]])).rows[0].s).toBe(70);
    expect((await db.query(`select count(*)::int as n from public.attribute_history where player_id = $1 and reason = 'baseline'`, [m.a[0]])).rows[0].n).toBe(1);
  });
});

describe('automatic close when everyone has voted', () => {
  it('stays open while someone has not voted, and closes by itself on the last ballot', async () => {
    const { id, b, all } = await playedMatch();
    for (const p of all) await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    await setResult(organizer, id, 4, 1);
    const closed = async () => (await db.query(`select finalized_at is not null as closed, ratings_close_at > now() as open from public.matches where id = $1`, [id])).rows[0];

    for (const voter of all.slice(0, -1)) await vote(voter, id, ballot(voter, all, (p) => (p === b[0] ? 9 : 6)), voter === b[0] ? all[0] : b[0]);
    expect(await closed()).toEqual({ closed: false, open: true });

    // Correggere un voto già dato non chiude nulla finché manca qualcuno.
    await vote(all[0], id, ballot(all[0], all, () => 7), b[0]);
    expect(await closed()).toEqual({ closed: false, open: true });

    await vote(all.at(-1), id, ballot(all.at(-1), all, (p) => (p === b[0] ? 9 : 6)), b[0]);
    const row = (await db.query(`select finalized_at is not null as closed, mvp_id, match_quality is not null as quality from public.matches where id = $1`, [id])).rows[0];
    expect(row).toEqual({ closed: true, mvp_id: b[0], quality: true });
    expect((await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1 and reason = 'match'`, [id])).rows[0].n).toBeGreaterThan(0);
    await expect(vote(all[1], id, ballot(all[1], all, () => 7))).rejects.toThrow(/non sono aperte/);
  });
});

describe('admin_close_voting', () => {
  const close = (caller, id) => rpc(db, caller, `select public.admin_close_voting($1)`, [id]);

  it('lets only an admin close the votes before the deadline, and then closes the match as the deadline would', async () => {
    const { id, a, b, all } = await playedMatch();
    for (const p of all) {
      await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    }
    await expect(close(admin, id)).rejects.toThrow(/Inserisci prima il risultato/);
    await setResult(organizer, id, 5, 1);
    // Vota tutta la squadra tranne l'ultimo giocatore: la partita resta aperta.
    for (const voter of all.slice(0, -1)) {
      await vote(voter, id, ballot(voter, all, (p) => (p === b[0] ? 10 : 6)), voter === b[0] ? a[1] : b[0]);
    }

    // L'organizzatore e i giocatori non possono: solo un admin.
    await expect(close(organizer, id)).rejects.toThrow(/riservata agli admin/);
    await expect(close(a[0], id)).rejects.toThrow(/riservata agli admin/);
    expect((await db.query(`select finalized_at from public.matches where id = $1`, [id])).rows[0].finalized_at).toBeNull();

    await close(admin, id);
    const row = (await db.query(`select mvp_id, finalized_at is not null as closed, ratings_close_at <= now() as over from public.matches where id = $1`, [id])).rows[0];
    expect(row).toEqual({ mvp_id: b[0], closed: true, over: true });
    expect((await db.query(`select shooting::float as s from public.player_attributes where player_id = $1`, [b[0]])).rows[0].s).toBeCloseTo(62.77, 1);

    await expect(close(admin, id)).rejects.toThrow(/già chiuse/);
    await expect(vote(a[0], id, ballot(a[0], all, () => 7))).rejects.toThrow();
  });

  it('also closes a match whose deadline has already passed but that nobody has opened yet', async () => {
    const { id, all } = await playedMatch();
    await setResult(organizer, id, 2, 2);
    await vote(all[0], id, ballot(all[0], all, () => 7));
    await closeVoting(id);
    await close(admin, id);
    expect((await db.query(`select finalized_at is not null as closed from public.matches where id = $1`, [id])).rows[0].closed).toBe(true);
  });
});
