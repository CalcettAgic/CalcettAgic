import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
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
const configure = async () => {
  await db.query(`insert into private.app_config (key, value) values ('notify_url', 'https://x.test/notify'), ('notify_secret', 's3cret') on conflict (key) do update set value = excluded.value`);
  await db.query(`update public.notification_settings set enabled = true`);
};
const payload = async (kind, matchId = null, profileId = null) =>
  (await db.query(`select public.notification_payload($1, $2, $3) as p`, [kind, matchId, profileId])).rows[0].p;
const emails = (p) => p.recipients.map((r) => r.email).sort();
const emailOf = async (id) => (await db.query(`select email from auth.users where id = $1`, [id])).rows[0].email;

beforeAll(async () => {
  db = await createDb();
  await db.exec(NET_STUB);
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
});

async function playedMatch(size = 2) {
  const { id } = await createMatch(db, organizer, { playersPerTeam: size });
  const players = [];
  for (let i = 0; i < size * 2; i += 1) {
    const u = await createUser(db);
    await rpc(db, u, `select public.set_attendance($1, 'yes')`, [id]);
    players.push(u);
  }
  const assignments = players.map((p, i) => ({ player_id: p, team: i < size ? 'A' : 'B', slot: i % size, gk_order: (i % size) + 1 }));
  await rpc(db, organizer, `select public.save_teams($1, '1', '1', $2::jsonb)`, [id, JSON.stringify(assignments)]);
  await db.query(`update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
                  rsvp_deadline = now() - interval '3 hours' where id = $1`, [id]);
  return { id, players };
}
const setResult = async (id, a, b) => {
  const { rows } = await db.query(`select teams_updated_at::text as v from public.matches where id = $1`, [id]);
  return rpc(db, organizer, `select public.set_match_result($1, $2::timestamptz, $3, $4, '[]'::jsonb)`, [id, rows[0].v, a, b]);
};
const ballot = (voter, all) => all.filter((p) => p !== voter).map((p) => ({ player_id: p, overall: 7 }));
const vote = (voter, id, all) => rpc(db, voter, `select public.submit_ratings($1, $2::jsonb, null, null, null)`, [id, JSON.stringify(ballot(voter, all))]);

describe('notifications trigger', () => {
  it('does nothing without configuration and never breaks the match, even if the call fails', async () => {
    await createMatch(db, organizer);
    expect(await calls()).toEqual([]);

    await configure();
    await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
      returns bigint language plpgsql as $$ begin raise exception 'rete assente'; end; $$;`);
    const { id } = await createMatch(db, organizer);
    expect(id).toBeTruthy();
    await db.exec(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
      returns bigint language plpgsql as $$ begin insert into net.calls (url, body, headers) values (url, body, headers); return 1; end; $$;`);
  });

  it('notifies once per event: new match, result opened, match closed', async () => {
    await configure();
    await reset();
    const { id, players } = await playedMatch();
    expect((await calls()).filter((c) => c.kind === 'new_match').map((c) => c.match_id)).toContain(id);
    expect((await db.query(`select headers->>'x-notify-secret' as s from net.calls limit 1`)).rows[0].s).toBe('s3cret');

    await reset();
    await setResult(id, 2, 1);
    expect(await calls()).toEqual([{ kind: 'result_open', match_id: id, profile_id: null }]);

    await reset();
    await setResult(id, 3, 1);
    expect(await calls()).toEqual([]);
    for (const p of players) await vote(p, id, players);
    expect(await calls()).toEqual([{ kind: 'closed', match_id: id, profile_id: null }]);
  });
});

describe('notification_payload', () => {
  it('is reachable only by the service role: nobody logged in can read the recipients', async () => {
    const { id } = await createMatch(db, organizer);
    await expect(rpc(db, admin, `select public.notification_payload('new_match', $1, null)`, [id])).rejects.toThrow(/permission denied/);
    await expect(rpc(db, organizer, `select private.notify_event('test', null, null)`)).rejects.toThrow();
  });

  it('new match: every active member except the organizer and who opted out, once', async () => {
    const { id } = await createMatch(db, organizer);
    const member = await createUser(db);
    const quiet = await createUser(db);
    const pending = await createUser(db, { status: 'pending' });
    await rpc(db, quiet, `select public.set_email_notifications(false)`);

    const first = await payload('new_match', id);
    const all = (await db.query(`select u.email from auth.users u join public.profiles p on p.id = u.id where p.status = 'active'`)).rows.map((r) => r.email);
    expect(first.skip).toBe(false);
    expect(first.match).toMatchObject({ id, venue: expect.any(String), players_per_team: 5 });
    expect(emails(first)).toContain(await emailOf(member));
    expect(emails(first)).not.toContain(await emailOf(organizer));
    expect(emails(first)).not.toContain(await emailOf(quiet));
    expect(emails(first)).not.toContain(await emailOf(pending));
    expect(emails(first).length).toBeLessThan(all.length);

    expect(await payload('new_match', id)).toEqual({ skip: true, reason: 'già inviato' });
    await rpc(db, quiet, `select public.set_email_notifications(true)`);
    expect(await rpc(db, quiet, `select count(*)::int as n from public.email_opt_out`)).toEqual([{ n: 0 }]);
  });

  it('result and reminder go to the players only, the reminder only to who has not voted, and only while voting is open', async () => {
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

  it('closed goes to every active member and names the MVP', async () => {
    const { id, players } = await playedMatch();
    const bystander = await createUser(db);
    await setResult(id, 1, 0);
    for (const p of players) {
      await rpc(db, p, `select public.submit_ratings($1, $2::jsonb, $3, null, null)`,
        [id, JSON.stringify(ballot(p, players)), p === players[0] ? players[1] : players[0]]);
    }
    const closed = await payload('closed', id);
    expect(closed.match.mvp).toBeTruthy();
    expect(closed.match).toMatchObject({ score_a: 1, score_b: 0 });
    expect(emails(closed)).toContain(await emailOf(bystander));
  });

  it('test email: only the requested admin, nothing is logged', async () => {
    const result = await payload('test', null, admin);
    expect(result).toEqual({ skip: false, kind: 'test', match: null, recipients: [{ email: await emailOf(admin), name: expect.any(String) }] });
    expect(await payload('test', null, admin)).toMatchObject({ skip: false });
    await expect(payload('boh')).rejects.toThrow(/non valido/);
  });
});

describe('admin switches', () => {
  it('starts with every notice off, lets only admins turn them on, and keeps disabled notices silent', async () => {
    await db.query(`update public.notification_settings set enabled = false`);
    await configure();
    await db.query(`update public.notification_settings set enabled = false`);
    await reset();
    const { id } = await createMatch(db, organizer);
    expect(await calls()).toEqual([]);
    expect(await payload('new_match', id)).toEqual({ skip: true, reason: 'avviso disattivato' });

    await expect(rpc(db, organizer, `select public.admin_set_notification('new_match', true)`)).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, admin, `select public.admin_set_notification('boh', true)`)).rejects.toThrow(/non valido/);
    await rpc(db, admin, `select public.admin_set_notification('new_match', true)`);
    await reset();
    await createMatch(db, organizer);
    expect((await calls()).map((c) => c.kind)).toEqual(['new_match']);
    await rpc(db, admin, `select public.admin_set_notification('new_match', false)`);
    await reset();
    await createMatch(db, organizer);
    expect(await calls()).toEqual([]);

    expect(await rpc(db, admin, `select kind from public.notification_settings order by kind`)).toHaveLength(4);
    expect(await rpc(db, organizer, `select kind from public.notification_settings`)).toEqual([]);
    await rpc(db, admin, `select public.admin_send_test_email()`);
    await db.query(`update public.notification_settings set enabled = true`);
  });
});

describe('reminders and the test button', () => {
  it('limits new-match notices to 5 every 24 hours, whoever creates the matches', async () => {
    await db.query(`delete from private.notification_log`);
    const ids = [];
    for (let i = 0; i < 6; i += 1) ids.push((await createMatch(db, organizer)).id);
    const results = [];
    for (const id of ids) results.push((await payload('new_match', id)).skip);
    expect(results).toEqual([false, false, false, false, false, true]);
    expect((await payload('new_match', ids[5])).reason).toMatch(/troppi avvisi/);
    await db.query(`delete from private.notification_log`);
  });

  it('asks for a reminder once, only for matches within 24 hours of the vote deadline', async () => {
    const soon = await playedMatch();
    await setResult(soon.id, 1, 1);
    const early = await playedMatch();
    await setResult(early.id, 1, 1);
    await db.query(`update public.matches set ratings_close_at = now() + interval '20 hours' where id = $1`, [soon.id]);
    await reset();

    expect((await db.query(`select private.send_due_reminders() as n`)).rows[0].n).toBe(1);
    expect(await calls()).toEqual([{ kind: 'reminder', match_id: soon.id, profile_id: null }]);
    await payload('reminder', soon.id);
    expect((await db.query(`select private.send_due_reminders() as n`)).rows[0].n).toBe(0);
  });

  it('lets only an admin ask for a test email, and says so when email is not configured', async () => {
    await expect(rpc(db, organizer, `select public.admin_send_test_email()`)).rejects.toThrow(/riservata agli admin/);
    await reset();
    await rpc(db, admin, `select public.admin_send_test_email()`);
    expect(await calls()).toEqual([{ kind: 'test', match_id: null, profile_id: admin }]);

    await db.query(`delete from private.app_config`);
    await expect(rpc(db, admin, `select public.admin_send_test_email()`)).rejects.toThrow(/non sono ancora configurate/);
    await configure();
  });
});
