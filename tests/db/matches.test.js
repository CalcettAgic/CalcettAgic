import { beforeAll, describe, expect, it } from 'vitest';
import { as, attendance, createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let organizer;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
});

async function users(n) {
  const ids = [];
  for (let i = 0; i < n; i += 1) ids.push(await createUser(db));
  return ids;
}

const respond = (userId, matchId, response) =>
  rpc(db, userId, `select public.set_attendance($1, $2) as s`, [matchId, response]).then((r) => r[0].s);

const organize = (userId, matchId, playerId, action) =>
  rpc(db, userId, `select public.organizer_set_attendance($1, $2, $3) as s`, [matchId, playerId, action]).then((r) => r[0].s);

describe('access', () => {
  it('pending users cannot read or create matches', async () => {
    const pending = await createUser(db, { status: 'pending' });
    await createMatch(db, organizer);
    const rows = await rpc(db, pending, `select id from public.matches`);
    expect(rows).toEqual([]);
    await expect(rpc(db, pending, `select public.create_venue('X campo', null, null)`)).rejects.toThrow(/membri attivi/);
  });

  it('blocks direct writes on matches, venues and attendances', async () => {
    const { id } = await createMatch(db, organizer);
    await expect(rpc(db, organizer, `update public.matches set players_per_team = 11 where id = $1`, [id]))
      .rejects.toThrow(/permission denied/);
    await expect(rpc(db, organizer, `insert into public.venues (name) values ('Hack')`)).rejects.toThrow(/permission denied/);
    await expect(rpc(db, organizer, `insert into public.attendances (match_id, player_id, status) values ($1, $2, 'confirmed')`,
      [id, organizer])).rejects.toThrow(/permission denied/);
  });

  it('users cannot change their own role or status', async () => {
    const user = await createUser(db);
    await expect(rpc(db, user, `update public.profiles set app_role = 'admin' where id = $1`, [user]))
      .rejects.toThrow(/permission denied/);
  });
});

describe('set_attendance', () => {
  it('fills capacity, then queues; repeating yes keeps the position', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, e] = await users(5);
    for (const u of [a, b, c, d]) expect(await respond(u, id, 'yes')).toBe('confirmed');
    expect(await respond(e, id, 'yes')).toBe('waitlist');
    expect(await respond(e, id, 'yes')).toBe('waitlist');
  });

  it('does not promote automatically and newcomers cannot jump the queue', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, queued, late] = await users(6);
    for (const u of [a, b, c, d]) await respond(u, id, 'yes');
    await respond(queued, id, 'yes');
    expect(await respond(a, id, 'no')).toBe('declined');
    expect(await respond(late, id, 'yes')).toBe('waitlist');
    const rows = await attendance(db, id);
    expect(rows.find((r) => r.player_id === queued).status).toBe('waitlist');
  });

  it('maybe does not take a seat', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, m] = await users(5);
    expect(await respond(m, id, 'maybe')).toBe('maybe');
    for (const u of [a, b, c, d]) expect(await respond(u, id, 'yes')).toBe('confirmed');
  });

  it('after the deadline only "no" is accepted', async () => {
    const { id } = await createMatch(db, organizer);
    await db.query(`update public.matches set rsvp_deadline = now() - interval '1 minute' where id = $1`, [id]);
    const u = await createUser(db);
    await expect(respond(u, id, 'yes')).rejects.toThrow(/scadenza/);
    await expect(respond(u, id, 'maybe')).rejects.toThrow(/scadenza/);
    expect(await respond(u, id, 'no')).toBe('declined');
  });

  it('cancelled matches reject responses', async () => {
    const { id } = await createMatch(db, organizer);
    await rpc(db, organizer, `select public.cancel_match($1)`, [id]);
    await expect(respond(organizer, id, 'yes')).rejects.toThrow(/annullata/);
  });
});

describe('organizer actions', () => {
  it('only organizer or admin can manage; promote needs a free seat', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, q, stranger] = await users(6);
    for (const u of [a, b, c, d]) await respond(u, id, 'yes');
    await respond(q, id, 'yes');

    await expect(organize(stranger, id, q, 'promote')).rejects.toThrow(/organizzatore o un admin/);
    await expect(organize(organizer, id, q, 'promote')).rejects.toThrow(/piena/);

    expect(await organize(admin, id, a, 'remove')).toBe('declined');
    expect(await organize(organizer, id, q, 'promote')).toBe('confirmed');
  });

  it('demoted players go to the head of the waitlist', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, q] = await users(5);
    for (const u of [a, b, c, d]) await respond(u, id, 'yes');
    await respond(q, id, 'yes');
    await organize(organizer, id, b, 'demote');
    const { rows } = await db.query(
      `select player_id from public.attendances where match_id = $1 and status = 'waitlist' order by waitlist_pos`, [id]);
    expect(rows.map((r) => r.player_id)).toEqual([b, q]);
  });

  it('mode change cannot go below the confirmed players', async () => {
    const { id, venueId } = await createMatch(db, organizer, { playersPerTeam: 3 });
    const players = await users(6);
    for (const u of players) await respond(u, id, 'yes');
    const update = (ppt) => rpc(db, organizer,
      `select public.update_match($1, $2, m.starts_at, m.ends_at, m.rsvp_deadline, $3, null)
       from public.matches m where m.id = $1`, [id, venueId, ppt]);
    await expect(update(2)).rejects.toThrow(/6 confermati/);
    await update(4);
    const { rows } = await db.query(`select players_per_team from public.matches where id = $1`, [id]);
    expect(rows[0].players_per_team).toBe(4);
  });

  it('quick mode change only touches players_per_team and is limited to managers', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 5 });
    const before = (await db.query(`select starts_at, rsvp_deadline from public.matches where id = $1`, [id])).rows[0];
    const stranger = await createUser(db);
    await expect(rpc(db, stranger, `select public.set_match_players_per_team($1, 6)`, [id])).rejects.toThrow(/organizzatore o un admin/);
    await expect(rpc(db, organizer, `select public.set_match_players_per_team($1, 12)`, [id])).rejects.toThrow(/non valida/);
    await rpc(db, admin, `select public.set_match_players_per_team($1, 6)`, [id]);
    const after = (await db.query(`select players_per_team, starts_at, rsvp_deadline from public.matches where id = $1`, [id])).rows[0];
    expect(after).toMatchObject({ players_per_team: 6, starts_at: before.starts_at, rsvp_deadline: before.rsvp_deadline });
  });

  it('rejects null responses and actions', async () => {
    const { id } = await createMatch(db, organizer);
    const u = await createUser(db);
    await expect(respond(u, id, null)).rejects.toThrow(/non valida/);
    await respond(u, id, 'yes');
    await expect(organize(organizer, id, u, null)).rejects.toThrow(/non valida/);
  });

  it('rejects a past rsvp deadline on create and when changed, but allows other edits after it', async () => {
    await expect(createMatch(db, organizer, { hoursAhead: 5, deadlineHoursAhead: -1 })).rejects.toThrow(/nel futuro/);

    const { id, venueId } = await createMatch(db, organizer);
    await db.query(`update public.matches set rsvp_deadline = now() - interval '1 hour' where id = $1`, [id]);
    const edit = (deadlineSql) => rpc(db, organizer,
      `select public.update_match($1, $2, m.starts_at, m.ends_at, ${deadlineSql}, m.players_per_team, 'nuove note')
       from public.matches m where m.id = $1`, [id, venueId]);
    await edit('m.rsvp_deadline');
    await expect(edit(`now() - interval '2 hours'`)).rejects.toThrow(/nel futuro/);
  });
});

describe('member lifecycle', () => {
  it('disabling a member frees future seats without auto promotion', async () => {
    const { id } = await createMatch(db, organizer, { playersPerTeam: 2 });
    const [a, b, c, d, q] = await users(5);
    for (const u of [a, b, c, d]) await respond(u, id, 'yes');
    await respond(q, id, 'yes');
    await rpc(db, admin, `select public.admin_set_member_status($1, 'disabled')`, [a]);
    const rows = await attendance(db, id);
    expect(rows.find((r) => r.player_id === a).status).toBe('declined');
    expect(rows.find((r) => r.player_id === q).status).toBe('waitlist');
    await expect(respond(a, id, 'yes')).rejects.toThrow(/membri attivi/);
  });

  it('update_my_profile cleans secondary roles', async () => {
    const u = await createUser(db, { name: 'Mario Rossi' });
    await rpc(db, u, `select public.update_my_profile('Mario Rossi', ' Super ', 'MID', '{MID,FWD,FWD,DEF}', 'left')`);
    const rows = await as(db, u, async () =>
      (await db.query(`select full_name, nickname, preferred_role, secondary_roles::text as secondary, foot
                       from public.profiles where id = $1`, [u])).rows);
    expect(rows[0]).toMatchObject({ full_name: 'Mario Rossi', nickname: 'Super', preferred_role: 'MID', foot: 'left' });
    expect(rows[0].secondary).toBe('{DEF,FWD}');
  });

  it('tagline: optional, 2-40 chars, single line, only for active members', async () => {
    const [u] = await users(1);
    const set = (caller, text) => rpc(db, caller, `select public.set_my_tagline($1)`, [text]);
    const read = async () => (await db.query(`select tagline from public.profiles where id = $1`, [u])).rows[0].tagline;
    await set(u, '  Il muro di Agic ');
    expect(await read()).toBe('Il muro di Agic');
    await expect(set(u, 'x')).rejects.toThrow(/tra 2 e 40/);
    await expect(set(u, 'y'.repeat(41))).rejects.toThrow(/tra 2 e 40/);
    await expect(set(u, 'riga uno\nriga due')).rejects.toThrow(/una sola riga/);
    await set(u, '   ');
    expect(await read()).toBeNull();
    const pending = await createUser(db, { status: 'pending' });
    await expect(set(pending, 'Ciao ciao')).rejects.toThrow(/membri attivi/);
    await expect(rpc(db, u, `update public.profiles set tagline = 'hack' where id = $1`, [u])).rejects.toThrow(/permission denied/);
  });

  it('nicknames are unique ignoring case and spaces', async () => {
    const u1 = await createUser(db, { name: 'Nome Cognome' });
    const u2 = await createUser(db, { name: 'Nome Cognome' });
    const save = (u, nick) => rpc(db, u, `select public.update_my_profile('Nome Cognome', $1, 'MID', '{}', 'right')`, [nick]);
    await save(u1, 'Bomber');
    await expect(save(u2, ' bomber ')).rejects.toThrow(/già usato/);
    await save(u1, 'Bomber');
    await save(u2, 'Bomber2');
  });
});
