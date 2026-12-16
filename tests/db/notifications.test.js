import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let admin2;
let organizer;

// Finto pg_net: registra le chiamate invece di farle.
const NET_STUB = `
  create schema net;
  create table net.calls (id serial primary key, url text, body jsonb, headers jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
  returns bigint language plpgsql as $$ begin insert into net.calls (url, body, headers) values (url, body, headers); return 1; end; $$;
`;

const calls = async () => (await db.query(`select body from net.calls order by id`)).rows.map((r) => r.body);
const reset = () => db.query(`truncate net.calls`);
const configure = () => db.query(`insert into private.app_config (key, value) values ('notify_url', 'https://x.test/notify'), ('notify_secret', 's3cret') on conflict (key) do update set value = excluded.value`);
const switches = (enabled) => db.query(`update public.notification_settings set enabled = $1`, [enabled]);
const logRows = async () => (await db.query(`select kind from private.notification_log order by kind`)).rows.map((r) => r.kind);
const payload = async (kind, matchId = null, profileId = null) =>
  (await db.query(`select public.notification_payload($1, $2, $3) as p`, [kind, matchId, profileId])).rows[0].p;
const emails = (p) => p.recipients.map((r) => r.email).sort();
const emailOf = async (id) => (await db.query(`select email from auth.users where id = $1`, [id])).rows[0].email;
const grant = (profile, { status = 'ok', at = '2026-12-01T10:00:00Z' } = {}) => db.query(
  `insert into private.gmail_grants (profile_id, email, token_cipher, status, granted_at) values ($1, $2, 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb', $3, $4)
   on conflict (profile_id) do update set status = excluded.status, granted_at = excluded.granted_at`,
  [profile, `${profile.slice(-4)}@gmail.test`, status, at]);

beforeAll(async () => {
  db = await createDb();
  await db.exec(NET_STUB);
  admin = await createUser(db, { role: 'admin' });
  admin2 = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
  await grant(admin);
});

async function playedMatch(size = 2, creator = organizer) {
  const { id } = await createMatch(db, creator, { playersPerTeam: size });
  const players = [];
  for (let i = 0; i < size * 2; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({ player_id: p, team: i < size ? 'A' : 'B', slot: i % size, gk_order: (i % size) + 1 }));
  await rpc(db, creator, `select public.save_teams($1, '1', '1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, players };
}
const setResult = async (id, a, b, caller = organizer) => {
  const { rows } = await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id]);
  return rpc(db, caller, `select public.set_match_result($1, $2::timestamptz, $3, $4, '[]'::jsonb)`, [id, rows[0].v, a, b]);
};
const ballot = (voter, all) => all.filter((p) => p !== voter).map((p) => ({ player_id: p, overall: 7 }));
const vote = (voter, id, all, mvp = null) => rpc(db, voter, `select public.submit_ratings($1, $2::jsonb, $3, null, null)`, [id, JSON.stringify(ballot(voter, all)), mvp]);

describe('read-only transactions', () => {
  it('no function that takes locks is declared stable: PostgREST runs those read-only, so the call would fail from the site', async () => {
    const { rows } = await db.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.provolatile <> 'v'
         and (p.prosrc like '%lock_active_caller%' or p.prosrc like '%lock_match%' or p.prosrc ilike '%for share%' or p.prosrc ilike '%for update%')`);
    expect(rows).toEqual([]);
  });
});

describe('triggers', () => {
  it('do nothing without configuration, and never break the match', async () => {
    await switches(true);
    await createMatch(db, organizer);
    const { id } = await playedMatch();
    await setResult(id, 2, 1);
    expect(await calls()).toEqual([]);
  });

  it('a new match never sends anything by itself; result and close do, only when the switch is on', async () => {
    await configure();
    await switches(false);
    await reset();
    const { id, players } = await playedMatch();
    await setResult(id, 2, 1);
    expect(await calls()).toEqual([]);

    await switches(true);
    await reset();
    const second = await playedMatch();
    expect(await calls()).toEqual([]);
    await setResult(second.id, 2, 1);
    expect(await calls()).toEqual([{ kind: 'result_open', match_id: second.id, profile_id: null }]);
    expect((await db.query(`select headers->>'x-notify-secret' as s from net.calls limit 1`)).rows[0].s).toBe('s3cret');

    await reset();
    for (const p of second.players) await vote(p, second.id, second.players);
    expect(await calls()).toEqual([{ kind: 'closed', match_id: second.id, profile_id: null }]);
    expect(players).toHaveLength(4);
  });
});

describe('notification_payload', () => {
  it('is reachable only by the service role: nobody logged in can read recipients or grants', async () => {
    const { id } = await createMatch(db, organizer);
    await expect(rpc(db, admin, `select public.notification_payload('new_match', $1, null)`, [id])).rejects.toThrow(/permission denied/);
    await expect(rpc(db, admin, `select public.gmail_grants_for(array[$1]::uuid[])`, [admin])).rejects.toThrow(/permission denied/);
    await expect(rpc(db, admin, `select public.store_gmail_grant($1, 'a@b.it', 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb')`, [admin])).rejects.toThrow(/permission denied/);
    await expect(rpc(db, admin, `select public.release_notification('new_match', $1)`, [id])).rejects.toThrow(/permission denied/);
    await expect(rpc(db, organizer, `select private.notify_event('test', null, null)`)).rejects.toThrow();
    await expect(rpc(db, admin, `select * from private.gmail_grants`)).rejects.toThrow();
  });

  it('without any admin Gmail it says so and does not mark a new match as sent', async () => {
    await db.query(`delete from private.gmail_grants`);
    const { id } = await createMatch(db, organizer);
    const result = await payload('new_match', id);
    expect(result).toMatchObject({ skip: true, no_sender: true });
    expect(await logRows()).toEqual([]);
    await grant(admin);
    expect((await payload('new_match', id)).skip).toBe(false);
  });

  it('new match: every active member except the creator and who opted out, once, with the right senders', async () => {
    await db.query(`delete from private.notification_log`);
    const { id } = await createMatch(db, organizer);
    const member = await createUser(db);
    const quiet = await createUser(db);
    const pending = await createUser(db, { status: 'pending' });
    await rpc(db, quiet, `select public.set_email_notifications(false)`);

    const first = await payload('new_match', id);
    expect(first.skip).toBe(false);
    expect(first.senders).toEqual([admin]);
    expect(first.match).toMatchObject({ id, venue: expect.any(String), players_per_team: 5 });
    expect(emails(first)).toContain(await emailOf(member));
    expect(emails(first)).not.toContain(await emailOf(organizer));
    expect(emails(first)).not.toContain(await emailOf(quiet));
    expect(emails(first)).not.toContain(await emailOf(pending));

    expect(await payload('new_match', id)).toEqual({ skip: true, reason: 'già inviato' });
    await rpc(db, quiet, `select public.set_email_notifications(true)`);
    expect(await rpc(db, quiet, `select count(*)::int as n from public.email_opt_out`)).toEqual([{ n: 0 }]);
  });

  it('chooses the sender: the creator if admin, who closed early, else the oldest valid admin; expired ones never', async () => {
    await db.query(`delete from private.gmail_grants`);
    await grant(admin, { at: '2026-12-01T10:00:00Z' });
    await grant(admin2, { at: '2026-12-02T10:00:00Z' });

    const byOrganizer = await createMatch(db, organizer);
    expect((await payload('new_match', byOrganizer.id)).senders).toEqual([admin, admin2]);

    const byAdmin2 = await createMatch(db, admin2);
    expect((await payload('new_match', byAdmin2.id)).senders).toEqual([admin2, admin]);

    await grant(admin2, { status: 'expired', at: '2026-12-02T10:00:00Z' });
    const another = await createMatch(db, admin2);
    expect((await payload('new_match', another.id)).senders).toEqual([admin]);

    expect((await payload('test', null, admin2)).skip).toBe(true);
    expect((await payload('test', null, admin)).senders).toEqual([admin]);
    await grant(admin2);
  });

  it('result and reminder go to the players only (reminder only to who has not voted), and only while voting is open', async () => {
    await switches(true);
    const { id, players } = await playedMatch();
    const bystander = await createUser(db);
    expect(await payload('result_open', id)).toEqual({ skip: true, reason: 'avviso non più necessario' });
    await setResult(id, 4, 2);

    const result = await payload('result_open', id);
    expect(emails(result)).toEqual(await Promise.all(players.map(emailOf)).then((e) => e.sort()));
    expect(emails(result)).not.toContain(await emailOf(bystander));

    await vote(players[0], id, players);
    const reminder = await payload('reminder', id);
    expect(emails(reminder)).toEqual(await Promise.all(players.slice(1).map(emailOf)).then((e) => e.sort()));
    expect(reminder.match).toMatchObject({ voters: 1, roster: 4 });
  });

  it('closed goes to every active member, names the MVP, and comes from who closed the votes early', async () => {
    const { id, players } = await playedMatch(2, admin2);
    const bystander = await createUser(db);
    await setResult(id, 1, 0, admin2);
    await vote(players[0], id, players, players[1]);
    await rpc(db, admin, `select public.admin_close_voting($1)`, [id]);
    const closed = await payload('closed', id);
    expect(closed.senders[0]).toBe(admin);
    expect(closed.match).toMatchObject({ score_a: 1, score_b: 0 });
    expect(emails(closed)).toContain(await emailOf(bystander));
  });

  it('the disabled switch silences result, reminder and closed, but never the manual new match', async () => {
    await db.query(`delete from private.notification_log`);
    const { id } = await playedMatch();
    await setResult(id, 3, 3);
    await switches(false);
    expect(await payload('result_open', id)).toEqual({ skip: true, reason: 'avviso disattivato' });
    const fresh = await createMatch(db, organizer);
    expect((await payload('new_match', fresh.id)).skip).toBe(false);
    await switches(true);
  });

  it('a notice that could not be sent can be released and asked again', async () => {
    await db.query(`delete from private.notification_log`);
    const { id } = await createMatch(db, organizer);
    expect((await payload('new_match', id)).skip).toBe(false);
    expect(await payload('new_match', id)).toMatchObject({ skip: true, reason: 'già inviato' });
    await db.query(`select public.release_notification('new_match', $1)`, [id]);
    expect((await payload('new_match', id)).skip).toBe(false);
  });

  it('caps new-match notices at 5 every 24 hours', async () => {
    await db.query(`delete from private.notification_log`);
    const ids = [];
    for (let i = 0; i < 6; i += 1) ids.push((await createMatch(db, organizer)).id);
    const results = [];
    for (const id of ids) results.push((await payload('new_match', id)).skip);
    expect(results).toEqual([false, false, false, false, false, true]);
    await db.query(`delete from private.notification_log`);
  });

  it('test email: only the requested admin, nothing is logged', async () => {
    await db.query(`delete from private.notification_log`);
    const result = await payload('test', null, admin);
    expect(result).toMatchObject({ skip: false, kind: 'test', match: null, recipients: [{ email: await emailOf(admin), name: expect.any(String) }] });
    expect(await logRows()).toEqual([]);
    await expect(payload('boh')).rejects.toThrow(/non valido/);
  });
});

describe('Gmail grants', () => {
  it('stores a grant only for an active admin, and shows each admin only their own status', async () => {
    await db.query(`delete from private.gmail_grants`);
    expect(await rpc(db, admin, `select public.my_gmail_grant() as g`)).toEqual([{ g: { status: 'none' } }]);
    expect(await rpc(db, organizer, `select public.my_gmail_grant() as g`)).toEqual([{ g: { status: 'none' } }]);

    await db.query(`select public.store_gmail_grant($1, 'ad@gmail.test', 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb')`, [admin]);
    await expect(db.query(`select public.store_gmail_grant($1, 'o@gmail.test', 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb')`, [organizer])).rejects.toThrow(/Solo un admin/);
    const mine = (await rpc(db, admin, `select public.my_gmail_grant() as g`))[0].g;
    expect(mine).toMatchObject({ status: 'ok', email: 'ad@gmail.test' });
    expect(JSON.stringify(mine)).not.toContain('bbbb');
    expect((await rpc(db, admin2, `select public.my_gmail_grant() as g`))[0].g.status).toBe('none');

    await db.query(`select public.mark_gmail_grant($1, false)`, [admin]);
    expect((await rpc(db, admin, `select public.my_gmail_grant() as g`))[0].g.status).toBe('expired');
    expect((await db.query(`select public.gmail_grants_for(array[$1]::uuid[]) as g`, [admin])).rows[0].g).toEqual([]);
    await db.query(`select public.mark_gmail_grant($1, true)`, [admin]);
    expect((await db.query(`select public.gmail_grants_for(array[$1]::uuid[]) as g`, [admin])).rows[0].g[0]).toMatchObject({ profile_id: admin, email: 'ad@gmail.test' });
  });
});

describe('manual new match and test email', () => {
  it('lets only an admin with a valid Gmail request the new-match email, once, for a match that has not started', async () => {
    await db.query(`delete from private.gmail_grants`);
    await db.query(`delete from private.notification_log`);
    const { id } = await createMatch(db, organizer);
    await expect(rpc(db, organizer, `select public.admin_request_notification('new_match', $1)`, [id])).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, admin, `select public.admin_request_notification('new_match', $1)`, [id])).rejects.toThrow(/Collega prima il tuo Gmail/);
    await expect(rpc(db, admin, `select public.admin_request_notification('boh', $1)`, [id])).rejects.toThrow(/non valido/);
    await expect(rpc(db, admin, `select public.admin_request_notification('closed', $1)`, [id])).rejects.toThrow(/nessuna email in attesa/);

    await grant(admin);
    await grant(admin2);
    await reset();
    await rpc(db, admin2, `select public.admin_request_notification('new_match', $1)`, [id]);
    expect(await calls()).toEqual([{ kind: 'new_match', match_id: id, profile_id: admin2 }]);
    expect((await payload('new_match', id, admin2)).senders[0]).toBe(admin2);
    await expect(rpc(db, admin, `select public.admin_request_notification('new_match', $1)`, [id])).rejects.toThrow(/già stata inviata/);

    const { id: past } = await playedMatch();
    await expect(rpc(db, admin, `select public.admin_request_notification('new_match', $1)`, [past])).rejects.toThrow(/non è più in programma/);
  });

  it('works even with the automatic switches off, and the test email needs the admin own Gmail', async () => {
    await switches(false);
    await grant(admin);
    const { id } = await createMatch(db, organizer);
    await reset();
    await rpc(db, admin, `select public.admin_request_notification('new_match', $1)`, [id]);
    expect((await calls()).map((c) => c.kind)).toEqual(['new_match']);

    await expect(rpc(db, organizer, `select public.admin_send_test_email()`)).rejects.toThrow(/riservata agli admin/);
    await reset();
    await rpc(db, admin, `select public.admin_send_test_email()`);
    expect(await calls()).toEqual([{ kind: 'test', match_id: null, profile_id: admin }]);

    await db.query(`delete from private.gmail_grants where profile_id = $1`, [admin]);
    await expect(rpc(db, admin, `select public.admin_send_test_email()`)).rejects.toThrow(/Collega prima il tuo Gmail/);
    await db.query(`delete from private.app_config`);
    await grant(admin);
    await expect(rpc(db, admin, `select public.admin_send_test_email()`)).rejects.toThrow(/non sono ancora configurate/);
    await configure();
    await switches(true);
  });
});

describe('hourly check', () => {
  const pending = async () => (await db.query(`select private.send_pending_notifications() as n`)).rows[0].n;

  it('asks only for the 24-hour reminder, once, and never for a notice already waiting for an admin', async () => {
    await switches(true);
    await db.query(`delete from private.notification_log`);
    await db.query(`delete from private.notification_pending`);
    const soon = await playedMatch();
    await setResult(soon.id, 1, 1);
    await db.query(`update public.matches set ratings_close_at = now() + interval '20 hours' where id = $1`, [soon.id]);
    const far = await playedMatch();
    await setResult(far.id, 1, 1);
    const waiting = await playedMatch();
    await setResult(waiting.id, 1, 1);
    await db.query(`update public.matches set ratings_close_at = now() + interval '10 hours' where id = $1`, [waiting.id]);
    await db.query(`insert into private.notification_pending (match_id, kind) values ($1, 'reminder')`, [waiting.id]);
    await reset();

    expect(await pending()).toBe(1);
    expect(await calls()).toEqual([{ kind: 'reminder', match_id: soon.id, profile_id: null }]);

    await payload('reminder', soon.id);
    await reset();
    expect(await pending()).toBe(0);
    expect(await calls()).toEqual([]);
  });
});

describe('notices waiting for an admin', () => {
  const waiting = async () => (await db.query(`select kind from private.notification_pending order by kind`)).rows.map((r) => r.kind);

  it('puts an unsendable notice on hold (not retried), and takes it off when it goes out or is no longer needed', async () => {
    await db.query(`delete from private.notification_pending`);
    await db.query(`delete from private.notification_log`);
    await switches(true);
    await db.query(`delete from private.gmail_grants`);
    const { id } = await playedMatch();
    await setResult(id, 3, 1);

    expect(await payload('result_open', id)).toMatchObject({ skip: true, no_sender: true });
    expect(await waiting()).toEqual(['result_open']);
    expect(await logRows()).toEqual([]);

    await grant(admin);
    expect((await payload('result_open', id)).skip).toBe(false);
    expect(await waiting()).toEqual([]);

    await db.query(`select public.release_notification('result_open', $1)`, [id]);
    expect(await waiting()).toEqual(['result_open']);
    expect(await logRows()).toEqual([]);

    await rpc(db, admin, `select public.admin_close_voting($1)`, [id]);
    expect(await payload('result_open', id)).toEqual({ skip: true, reason: 'avviso non più necessario' });
    expect(await waiting().then((rows) => rows.filter((kind) => kind === 'result_open'))).toEqual([]);
  });

  it('does not hold a notice that is switched off, a new match, or the test email', async () => {
    await db.query(`delete from private.notification_pending`);
    await db.query(`delete from private.gmail_grants`);
    await switches(false);
    const { id } = await playedMatch();
    await setResult(id, 1, 1);
    expect(await payload('result_open', id)).toMatchObject({ reason: 'avviso disattivato' });
    await switches(true);
    const fresh = await createMatch(db, organizer);
    expect(await payload('new_match', fresh.id)).toMatchObject({ no_sender: true });
    expect(await payload('test', null, admin)).toMatchObject({ no_sender: true });
    expect(await waiting()).toEqual([]);
    await grant(admin);
  });

  it('lets only admins list, send or dismiss the waiting notices; sending works even with the switch off and needs their own Gmail', async () => {
    await db.query(`delete from private.notification_pending`);
    await db.query(`delete from private.notification_log`);
    await db.query(`delete from private.gmail_grants`);
    await switches(true);
    const { id } = await playedMatch();
    await setResult(id, 5, 0);
    await payload('result_open', id);
    await payload('reminder', id).catch(() => null);

    await expect(rpc(db, organizer, `select public.admin_list_pending_notifications() as p`)).rejects.toThrow(/riservata agli admin/);
    const list = (await rpc(db, admin, `select public.admin_list_pending_notifications() as p`))[0].p;
    expect(list).toHaveLength(2);
    expect(list.map((row) => row.kind).sort()).toEqual(['reminder', 'result_open']);
    expect(list[0]).toMatchObject({ match_id: id, score_a: 5, score_b: 0 });

    await expect(rpc(db, organizer, `select public.admin_request_notification('result_open', $1)`, [id])).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, admin, `select public.admin_request_notification('result_open', $1)`, [id])).rejects.toThrow(/Collega prima il tuo Gmail/);
    await grant(admin);
    await switches(false);
    await reset();
    await rpc(db, admin, `select public.admin_request_notification('result_open', $1)`, [id]);
    expect(await calls()).toEqual([{ kind: 'result_open', match_id: id, profile_id: admin }]);
    // Con p_profile_id valorizzato l'interruttore spento non ferma l'avviso: lo ha chiesto un admin.
    expect((await payload('result_open', id, admin)).skip).toBe(false);
    expect(await waiting()).toEqual(['reminder']);

    await expect(rpc(db, admin, `select public.admin_request_notification('closed', $1)`, [id])).rejects.toThrow(/nessuna email in attesa/);
    await expect(rpc(db, organizer, `select public.admin_dismiss_notification('reminder', $1)`, [id])).rejects.toThrow(/riservata agli admin/);
    await rpc(db, admin, `select public.admin_dismiss_notification('reminder', $1)`, [id]);
    expect(await waiting()).toEqual([]);
    // Scartata resta scartata: non la rimettono in coda ne' il controllo orario ne' una nuova richiesta dei trigger.
    expect(await logRows()).toContain('reminder');
    await db.query(`update public.matches set ratings_close_at = now() + interval '10 hours' where id = $1`, [id]);
    await reset();
    await db.query(`select private.send_pending_notifications()`);
    expect(await calls()).toEqual([]);
    expect(await payload('reminder', id, admin)).toEqual({ skip: true, reason: 'già inviato' });
    await switches(true);
  });
});
