import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let organizer;
let member;
let matchId;

const FILE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view?usp=sharing';
const statusOf = async (id) => (await db.query(`select status::text as s from public.profiles where id = $1`, [id])).rows[0].s;
const setViewer = (caller, target) => rpc(db, caller, `select public.admin_set_viewer($1)`, [target]);

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  organizer = await createUser(db);
  member = await createUser(db, { name: 'Mario Rossi' });
  ({ id: matchId } = await createMatch(db, organizer));
  await rpc(db, member, `select public.set_attendance($1, 'yes')`, [matchId]);
  await rpc(db, admin, `select public.admin_add_highlight('goal'::public.highlight_kind, 'Gol', $1, null, $2::uuid[])`, [FILE, [member]]);
});

describe('viewer (spettatore)', () => {
  it('is approved only by an admin, only from pending, rejected or disabled, never an admin or an active member', async () => {
    const pending = await createUser(db, { status: 'pending', name: 'Zio Pino' });
    await expect(setViewer(member, pending)).rejects.toThrow(/riservata agli admin/);
    await expect(setViewer(admin, member)).rejects.toThrow(/solo chi è in attesa/);
    await expect(setViewer(admin, admin)).rejects.toThrow(/tuo stato/);
    const otherAdmin = await createUser(db, { role: 'admin' });
    await expect(setViewer(admin, otherAdmin)).rejects.toThrow(/admin/);

    await setViewer(admin, pending);
    expect(await statusOf(pending)).toBe('viewer');
    await expect(setViewer(admin, pending)).rejects.toThrow(/solo chi è in attesa/);

    const rejected = await createUser(db, { status: 'rejected' });
    await setViewer(admin, rejected);
    expect(await statusOf(rejected)).toBe('viewer');
  });

  it('can read matches, players, summaries and the leaderboard, but is not an active member', async () => {
    const viewer = await createUser(db, { status: 'pending' });
    await setViewer(admin, viewer);

    expect(await rpc(db, viewer, `select public.is_active_member() as ok`)).toEqual([{ ok: true }]);
    expect(await rpc(db, viewer, `select public.is_full_member() as ok`)).toEqual([{ ok: false }]);
    expect(await rpc(db, viewer, `select public.is_admin() as ok`)).toEqual([{ ok: false }]);
    expect((await rpc(db, viewer, `select id from public.matches where id = $1`, [matchId])).length).toBe(1);
    expect((await rpc(db, viewer, `select 1 from public.attendances where match_id = $1`, [matchId])).length).toBe(1);
    expect((await rpc(db, viewer, `select full_name from public.profiles where id = $1`, [member]))[0].full_name).toBe('Mario Rossi');
    const board = (await rpc(db, viewer, `select public.get_leaderboard() as l`))[0].l;
    expect(board.map((row) => row.player_id)).toContain(member);
    expect(board.map((row) => row.player_id)).not.toContain(viewer);
    const active = await db.query(`select id from public.profiles where status = 'active' and id = $1`, [viewer]);
    expect(active.rows).toEqual([]);
  });

  it('can not write anything: attendance, matches, ratings, admin tools', async () => {
    const viewer = await createUser(db, { status: 'pending' });
    await setViewer(admin, viewer);
    await expect(rpc(db, viewer, `select public.set_attendance($1, 'yes')`, [matchId])).rejects.toThrow(/membri attivi/);
    await expect(rpc(db, viewer, `select public.create_venue('Campo X', null, null)`)).rejects.toThrow(/membri attivi/);
    await expect(rpc(db, viewer, `select public.update_my_profile('Nome Nuovo', null, null, '{}'::public.player_role[], null)`)).rejects.toThrow(/membri attivi/);
    await expect(rpc(db, viewer, `select public.submit_ratings($1, '[]'::jsonb, null, null, null)`, [matchId])).rejects.toThrow(/membri attivi/);
    await expect(rpc(db, viewer, `select public.admin_set_viewer($1)`, [member])).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, viewer, `select public.admin_list_members()`)).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, viewer, `insert into public.matches (venue_id) values (null)`)).rejects.toThrow(/permission denied/);
  });

  it('never sees highlights, reactions or the match video folder, which stay for real members', async () => {
    const viewer = await createUser(db, { status: 'pending' });
    await setViewer(admin, viewer);
    await rpc(db, admin, `select public.admin_set_match_video($1, 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp-_Q')`, [matchId]);
    expect((await rpc(db, viewer, `select id from public.highlights`)).length).toBe(0);
    expect((await rpc(db, viewer, `select 1 from public.highlight_players`)).length).toBe(0);
    expect((await rpc(db, viewer, `select 1 from public.match_videos`)).length).toBe(0);
    expect((await rpc(db, member, `select id from public.highlights`)).length).toBe(1);
    expect((await rpc(db, member, `select folder_id from public.match_videos`))[0].folder_id).toBe('1AbCdEfGhIjKlMnOp-_Q');
  });

  it('can be promoted to a full member by the admin, picking the colleague from the list', async () => {
    const viewer = await createUser(db, { status: 'pending', name: 'Carlo Bianchi' });
    await setViewer(admin, viewer);
    const entry = (await rpc(db, admin, `select public.admin_add_roster_entry('Carlo Bianchi', 'DEF', 'left') as id`))[0].id;
    await rpc(db, admin, `select public.admin_approve_member($1, $2)`, [viewer, entry]);
    expect(await statusOf(viewer)).toBe('active');
    expect((await db.query(`select preferred_role::text as r from public.profiles where id = $1`, [viewer])).rows[0].r).toBe('DEF');
    await rpc(db, viewer, `select public.set_attendance($1, 'maybe')`, [matchId]);
  });

  it('can be disabled like any other member', async () => {
    const viewer = await createUser(db, { status: 'pending' });
    await setViewer(admin, viewer);
    await rpc(db, admin, `select public.admin_set_member_status($1, 'disabled')`, [viewer]);
    expect(await statusOf(viewer)).toBe('disabled');
    expect(await rpc(db, viewer, `select public.is_active_member() as ok`)).toEqual([{ ok: false }]);
  });
});
