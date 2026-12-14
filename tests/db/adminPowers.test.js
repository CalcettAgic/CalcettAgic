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

// Partita 3 contro 3 con squadre salvate, già iniziata e con caratteristiche impostate.
async function playedMatch() {
  const { id } = await createMatch(db, organizer, { playersPerTeam: 3 });
  const players = [];
  for (let i = 0; i < 6; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({ player_id: p, team: i < 3 ? 'A' : 'B', slot: i % 3, gk_order: (i % 3) + 1 }));
  await rpc(db, organizer, `select public.save_teams($1, '1-1', '1-1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  for (const p of players) await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
  return { id, players };
}

const version = async (id) => (await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id])).rows[0].v;
const setResult = async (id, a, b, stats = []) => rpc(db, organizer,
  `select public.set_match_result($1, $2::timestamptz, $3, $4, $5::jsonb)`, [id, await version(id), a, b, JSON.stringify(stats)]);
const closeVoting = (id) => db.query(`update public.matches set ratings_close_at = now() - interval '1 minute' where id = $1`, [id]);
const finalize = (id, caller) => rpc(db, caller, `select public.finalize_match($1)`, [id]);
const snapshot = async (players) => (await db.query(
  `select player_id, shooting::float s, passing::float p, vision::float v, defending::float d, gk_reflexes::float g
   from public.player_attributes where player_id = any($1::uuid[]) order by player_id`, [players])).rows;

async function finalizedMatch() {
  const m = await playedMatch();
  await setResult(m.id, 4, 1, [{ player_id: m.players[2], goals: 3, own_goals: 0 }]);
  for (const voter of m.players) {
    const ballot = m.players.filter((p) => p !== voter).map((p) => ({ player_id: p, overall: p === m.players[2] ? 9 : 6 }));
    await rpc(db, voter, `select public.submit_ratings($1, $2::jsonb, $3, null, null)`,
      [m.id, JSON.stringify(ballot), voter === m.players[2] ? m.players[0] : m.players[2]]);
  }
  const before = await snapshot(m.players);
  await closeVoting(m.id);
  await finalize(m.id, m.players[0]);
  return { ...m, before };
}

describe('admin_reopen_match', () => {
  it('restores the exact attributes from before the match, reopens voting and lets the result be corrected', async () => {
    const m = await finalizedMatch();
    const after = await snapshot(m.players);
    expect(after).not.toEqual(m.before);

    await expect(rpc(db, organizer, `select public.admin_reopen_match($1)`, [m.id])).rejects.toThrow(/riservata agli admin/);
    await rpc(db, admin, `select public.admin_reopen_match($1)`, [m.id]);

    expect(await snapshot(m.players)).toEqual(m.before);
    const row = (await db.query(
      `select finalized_at, mvp_id, match_quality, ratings_close_at > now() as open from public.matches where id = $1`, [m.id])).rows[0];
    expect(row).toEqual({ finalized_at: null, mvp_id: null, match_quality: null, open: true });
    expect((await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [m.id])).rows[0].n).toBe(0);
    // I voti restano.
    expect((await db.query(`select count(*)::int as n from public.ratings where match_id = $1`, [m.id])).rows[0].n).toBe(30);

    // Ora il risultato si corregge e la partita si richiude con i nuovi numeri.
    await setResult(m.id, 1, 4, []);
    await closeVoting(m.id);
    await finalize(m.id, m.players[0]);
    expect((await db.query(`select score_a, score_b, finalized_at is not null as closed from public.matches where id = $1`, [m.id])).rows[0])
      .toEqual({ score_a: 1, score_b: 4, closed: true });
    expect(await snapshot(m.players)).not.toEqual(m.before);
  });

  it('refuses when the match is not closed or when later changes would be lost', async () => {
    const open = await playedMatch();
    await expect(rpc(db, admin, `select public.admin_reopen_match($1)`, [open.id])).rejects.toThrow(/non è chiusa/);

    const m = await finalizedMatch();
    await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [m.players[1], JSON.stringify({ ...BASE, pace: 75 })]);
    await expect(rpc(db, admin, `select public.admin_reopen_match($1)`, [m.id])).rejects.toThrow(/cambiate di nuovo/);
    expect((await db.query(`select finalized_at is not null as closed from public.matches where id = $1`, [m.id])).rows[0].closed).toBe(true);
  });
  it('also refuses when a later match with the same players was closed without writing any history', async () => {
    // Partite 2 contro 2 senza voti: i gol sono ignorati (meno di 6 giocatori), quindi la chiusura non scrive righe di storia.
    const smallMatch = async (players) => {
      const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
      for (const p of players) await rpc(db, p, `select public.set_attendance($1, 'yes')`, [id]);
      const assignments = players.map((p, i) => ({ player_id: p, team: i < 2 ? 'A' : 'B', slot: i % 2, gk_order: (i % 2) + 1 }));
      await rpc(db, organizer, `select public.save_teams($1, '1', '1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
      await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                      rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
      await setResult(id, 1, 0, []);
      await closeVoting(id);
      await finalize(id, players[0]);
      return id;
    };
    const four = [await createUser(db), await createUser(db), await createUser(db), await createUser(db)];
    for (const p of four) await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    const first = await smallMatch(four);
    expect((await db.query(`select count(*)::int as n from public.attribute_history where match_id = $1`, [first])).rows[0].n).toBe(0);

    // Una riapertura subito dopo, senza altro in mezzo, e' consentita.
    await rpc(db, admin, `select public.admin_reopen_match($1)`, [first]);
    await setResult(first, 1, 0, []);
    await closeVoting(first);
    await finalize(first, four[0]);

    const later = [four[0], four[1], await createUser(db), await createUser(db)];
    for (const p of later.slice(2)) await rpc(db, admin, `select public.admin_set_attributes($1, $2::jsonb)`, [p, JSON.stringify(BASE)]);
    await smallMatch(later);
    await expect(rpc(db, admin, `select public.admin_reopen_match($1)`, [first])).rejects.toThrow(/altre partite chiuse/);
  });
});

describe('admin_delete_match', () => {
  it('deletes an open match with everything attached, keeps highlights, and needs a reopen for closed ones', async () => {
    await expect(rpc(db, organizer, `select public.admin_delete_match($1)`, [(await playedMatch()).id])).rejects.toThrow(/riservata agli admin/);

    const m = await playedMatch();
    await setResult(m.id, 2, 2, []);
    const hl = (await rpc(db, admin,
      `select public.admin_add_highlight('goal', 'Gol', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', $1, '{}') as id`, [m.id]))[0].id;
    await rpc(db, admin, `select public.admin_delete_match($1)`, [m.id]);
    for (const table of ['matches', 'attendances', 'match_teams']) {
      const col = table === 'matches' ? 'id' : 'match_id';
      expect((await db.query(`select count(*)::int as n from public.${table} where ${col} = $1`, [m.id])).rows[0].n).toBe(0);
    }
    expect((await db.query(`select match_id from public.highlights where id = $1`, [hl])).rows[0].match_id).toBeNull();
    await expect(rpc(db, admin, `select public.admin_delete_match($1)`, [m.id])).rejects.toThrow(/non trovata/);

    const closed = await finalizedMatch();
    await expect(rpc(db, admin, `select public.admin_delete_match($1)`, [closed.id])).rejects.toThrow(/riaprila prima/);
    await rpc(db, admin, `select public.admin_reopen_match($1)`, [closed.id]);
    await rpc(db, admin, `select public.admin_delete_match($1)`, [closed.id]);
    expect(await snapshot(closed.players)).toEqual(closed.before);
  });
});

describe('organizer_set_attendance add', () => {
  it('lets only an admin sign up an active player, and only when there is room', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const a = await createUser(db);
    const b = await createUser(db);
    const pending = await createUser(db, { status: 'pending' });
    const stranger = await createUser(db);
    const add = (caller, who) => rpc(db, caller, `select public.organizer_set_attendance($1, $2, 'add') as s`, [id, who]);

    await expect(add(stranger, a)).rejects.toThrow(/Solo un admin/);
    // L'organizzatore (non admin) non puo' iscrivere nessuno al posto suo.
    await expect(add(organizer, a)).rejects.toThrow(/Solo un admin/);
    expect((await add(admin, a))[0].s).toBe('confirmed');
    await expect(add(admin, a)).rejects.toThrow(/già confermato/);
    await expect(add(admin, pending)).rejects.toThrow(/non è un membro attivo/);

    // Chi aveva detto "Non partecipo" viene confermato comunque.
    await rpc(db, b, `select public.set_attendance($1, 'no')`, [id]);
    expect((await add(admin, b))[0].s).toBe('confirmed');

    const filler = [await createUser(db), await createUser(db)];
    for (const f of filler) await add(admin, f);
    const extra = await createUser(db);
    await expect(add(admin, extra)).rejects.toThrow(/Partita piena/);
    const rows = (await db.query(`select status, waitlist_pos from public.attendances where match_id = $1 and player_id = $2`, [id, b])).rows;
    expect(rows[0]).toEqual({ status: 'confirmed', waitlist_pos: null });
  });
});

describe('admin_make_admin', () => {
  it('lets an admin promote another active member, and nobody else; there is no way to demote from the app', async () => {
    const colleague = await createUser(db, { name: 'Collega' });
    const role = async (id) => (await db.query(`select app_role from public.profiles where id = $1`, [id])).rows[0].app_role;

    await expect(rpc(db, colleague, `select public.admin_make_admin($1)`, [colleague])).rejects.toThrow(/riservata agli admin/);
    expect(await role(colleague)).toBe('user');
    await rpc(db, admin, `select public.admin_make_admin($1)`, [colleague]);
    expect(await role(colleague)).toBe('admin');

    const pending = await createUser(db, { status: 'pending' });
    await expect(rpc(db, admin, `select public.admin_make_admin($1)`, [pending])).rejects.toThrow(/non trovato o non attivo/);
    // L'admin nominato non puo' declassare l'altro: la funzione non esiste piu' (solo nomina).
    await expect(rpc(db, colleague, `select public.admin_set_app_role($1, 'user')`, [admin])).rejects.toThrow();
    expect(await role(admin)).toBe('admin');
  });
});
