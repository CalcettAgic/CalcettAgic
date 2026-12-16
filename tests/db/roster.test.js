import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
});

const add = (caller, name, role = null, foot = null) =>
  rpc(db, caller, `select public.admin_add_roster_entry($1, $2, $3) as id`, [name, role, foot]).then((r) => r[0].id);
const free = (caller) => rpc(db, caller, `select public.get_free_roster() as r`).then((r) => r[0].r);
const claim = (caller, entryId) => rpc(db, caller, `select public.claim_roster_entry($1)`, [entryId]);
const approve = async (id) => {
  const { claim_entry_id: seen } = (await db.query(`select claim_entry_id from public.profiles where id = $1`, [id])).rows[0];
  return rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [id, seen]);
};
const profileOf = async (id) => (await db.query(
  `select full_name, status, preferred_role, foot, claim_entry_id from public.profiles where id = $1`, [id])).rows[0];
const roster = () => rpc(db, admin, `select public.admin_list_roster() as r`).then((r) => r[0].r);

describe('admin_approve_member', () => {
  const approveWith = (caller, id, entry) => rpc(db, caller, `select public.admin_approve_member($1, $2)`, [id, entry]);

  it('lets an admin match a pending person to a colleague of the list and approve in one step', async () => {
    const entry = await add(admin, 'Paola Gialli', 'MID', 'right');
    const pending = await createUser(db, { status: 'pending', name: 'p.gialli' });
    await approveWith(admin, pending, entry);
    expect(await profileOf(pending)).toMatchObject({ full_name: 'Paola Gialli', status: 'active', preferred_role: 'MID', foot: 'right', claim_entry_id: null });
    expect((await roster()).find((e) => e.id === entry)).toMatchObject({ state: 'claimed' });
  });

  it('overrides what the person had picked, and frees the other pending request for the same name', async () => {
    const wanted = await add(admin, 'Rita Blu');
    const other = await add(admin, 'Sara Rosa');
    const first = await createUser(db, { status: 'pending', name: 'Rita' });
    const second = await createUser(db, { status: 'pending', name: 'Sara' });
    await claim(first, wanted);
    await approveWith(admin, second, wanted);
    expect(await profileOf(second)).toMatchObject({ full_name: 'Rita Blu', status: 'active' });
    expect((await profileOf(first)).claim_entry_id).toBeNull();
    await approveWith(admin, first, other);
    expect(await profileOf(first)).toMatchObject({ full_name: 'Sara Rosa', status: 'active' });
  });

  it('approves as a new player when no colleague is chosen, and keeps the Google name', async () => {
    const pending = await createUser(db, { status: 'pending', name: 'Nuovo Arrivato' });
    await approveWith(admin, pending, null);
    expect(await profileOf(pending)).toMatchObject({ full_name: 'Nuovo Arrivato', status: 'active' });
  });

  it('refuses non admins, taken names, people who are not pending and unknown entries', async () => {
    const user = await createUser(db);
    const pending = await createUser(db, { status: 'pending', name: 'Tizio' });
    const taken = await add(admin, 'Gia Preso');
    const owner = await createUser(db, { status: 'pending', name: 'Gia' });
    await approveWith(admin, owner, taken);

    await expect(approveWith(user, pending, null)).rejects.toThrow(/riservata agli admin/);
    await expect(approveWith(admin, pending, taken)).rejects.toThrow(/non è disponibile/);
    await expect(approveWith(admin, pending, '00000000-0000-4000-8000-00000000ffff')).rejects.toThrow(/non è disponibile/);
    await expect(approveWith(admin, owner, null)).rejects.toThrow(/non è più in attesa/);
    expect((await profileOf(pending)).status).toBe('pending');
  });
});

describe('roster management', () => {
  it('only admins manage the list; names are unique and checked against active members', async () => {
    const user = await createUser(db);
    await expect(add(user, 'Mario Rossi')).rejects.toThrow(/riservata agli admin/);
    await expect(add(admin, 'X')).rejects.toThrow(/tra 2 e 100/);
    const id = await add(admin, 'Mario Rossi', 'DEF', 'left');
    await expect(add(admin, ' mario rossi ')).rejects.toThrow(/già un collega/);
    await createUser(db, { name: 'Luigi Bianchi' });
    await expect(add(admin, 'Luigi Bianchi')).rejects.toThrow(/già un collega/);

    await rpc(db, admin, `select public.admin_update_roster_entry($1, 'Mario Rossi Jr', 'MID', null)`, [id]);
    expect((await roster()).find((e) => e.id === id)).toMatchObject({ full_name: 'Mario Rossi Jr', preferred_role: 'MID', state: 'free' });
    await rpc(db, admin, `select public.admin_delete_roster_entry($1)`, [id]);
    expect((await roster()).find((e) => e.id === id)).toBeUndefined();
  });

  it('the roster table is not readable by normal members', async () => {
    const user = await createUser(db);
    await add(admin, 'Solo Admin');
    expect(await rpc(db, user, `select * from public.roster_entries`)).toEqual([]);
    await expect(rpc(db, user, `insert into public.roster_entries (full_name) values ('Hack')`)).rejects.toThrow(/permission denied/);
  });
});

describe('claiming an identity', () => {
  it('a pending user picks a free name; the admin approval applies name, role and foot', async () => {
    const entry = await add(admin, 'Giulia Verdi', 'FWD', 'both');
    const pending = await createUser(db, { status: 'pending', name: 'giulia v.' });

    const list = await free(pending);
    expect(list.entries.map((e) => e.full_name)).toContain('Giulia Verdi');
    expect(list.mine).toBeNull();

    await claim(pending, entry);
    expect((await free(pending)).mine.full_name).toBe('Giulia Verdi');
    expect((await roster()).find((e) => e.id === entry).state).toBe('requested');

    await approve(pending);
    expect(await profileOf(pending)).toEqual({
      full_name: 'Giulia Verdi', status: 'active', preferred_role: 'FWD', foot: 'both', claim_entry_id: null,
    });
    expect((await roster()).find((e) => e.id === entry).state).toBe('claimed');
  });

  it('a name can be requested by one person only and never by active members', async () => {
    const entry = await add(admin, 'Paolo Neri');
    const first = await createUser(db, { status: 'pending' });
    const second = await createUser(db, { status: 'pending' });
    await claim(first, entry);
    await expect(claim(second, entry)).rejects.toThrow(/già stato scelto|non è disponibile/);
    expect((await free(second)).entries.map((e) => e.full_name)).not.toContain('Paolo Neri');

    await approve(first);
    await expect(claim(second, entry)).rejects.toThrow(/non è disponibile/);
    const active = await createUser(db);
    await expect(claim(active, entry)).rejects.toThrow(/in attesa di approvazione/);
    await expect(free(active)).rejects.toThrow(/in attesa di approvazione/);
  });

  it('the user can change or cancel the choice; the admin can clear it', async () => {
    const a = await add(admin, 'Anna Gialli');
    const b = await add(admin, 'Bruno Blu');
    const pending = await createUser(db, { status: 'pending' });
    await claim(pending, a);
    await claim(pending, b);
    expect((await free(pending)).mine.full_name).toBe('Bruno Blu');
    expect((await free(await createUser(db, { status: 'pending' }))).entries.map((e) => e.full_name)).toContain('Anna Gialli');
    await rpc(db, pending, `select public.cancel_roster_claim()`);
    expect((await profileOf(pending)).claim_entry_id).toBeNull();

    await claim(pending, a);
    await rpc(db, admin, `select public.admin_clear_claim($1)`, [pending]);
    expect((await profileOf(pending)).claim_entry_id).toBeNull();
    expect((await profileOf(pending)).status).toBe('pending');
  });

  it('rejecting a member releases the requested name', async () => {
    const entry = await add(admin, 'Carla Rosa');
    const pending = await createUser(db, { status: 'pending' });
    await claim(pending, entry);
    await rpc(db, admin, `select public.admin_set_member_status($1, 'rejected')`, [pending]);
    expect((await roster()).find((e) => e.id === entry).state).toBe('free');
  });

  it('an admin can undo a wrong match: the profile goes back to pending and its seats are freed', async () => {
    const entry = await add(admin, 'Dario Viola');
    const wrong = await createUser(db, { status: 'pending' });
    await claim(wrong, entry);
    await approve(wrong);

    const organizer = await createUser(db);
    const { id: matchId } = await createMatch(db, organizer);
    await rpc(db, wrong, `select public.set_attendance($1, 'yes')`, [matchId]);

    await rpc(db, admin, `select public.admin_release_roster_entry($1)`, [entry]);
    expect((await profileOf(wrong)).status).toBe('pending');
    expect((await roster()).find((e) => e.id === entry).state).toBe('free');
    const seats = await db.query(`select status from public.attendances where match_id = $1 and player_id = $2`, [matchId, wrong]);
    expect(seats.rows[0].status).toBe('declined');
    await expect(rpc(db, admin, `select public.admin_release_roster_entry($1)`, [entry])).rejects.toThrow(/nessuno/);
  });

  it('approval and unlinking are rejected when the reviewed state is stale', async () => {
    const a = await add(admin, 'Ivo Indaco');
    const b = await add(admin, 'Ugo Ocra');
    const pending = await createUser(db, { status: 'pending', name: 'ivo google' });
    await claim(pending, a);
    await claim(pending, b);
    const approveExpecting = (expected) =>
      rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [pending, expected]);
    await expect(rpc(db, admin, `select public.admin_set_member_status($1, 'active')`, [pending])).rejects.toThrow(/è cambiata/);
    await expect(approveExpecting(a)).rejects.toThrow(/è cambiata/);
    await approveExpecting(b);
    expect((await profileOf(pending)).full_name).toBe('Ugo Ocra');

    await expect(rpc(db, admin, `select public.admin_release_roster_entry($1, $2)`, [b, admin])).rejects.toThrow(/è cambiato/);
    await rpc(db, admin, `select public.admin_release_roster_entry($1, $2)`, [b, pending]);
    expect((await profileOf(pending)).full_name).toBe('ivo google');
  });

  it('a nameless profile cannot be approved without an identity', async () => {
    const pending = await createUser(db, { status: 'pending' });
    await db.query(`update public.profiles set full_name = '' where id = $1`, [pending]);
    await expect(approve(pending)).rejects.toThrow(/non ha un nome/);
  });

  it('editing a roster entry cannot reuse the name of an active member', async () => {
    const entry = await add(admin, 'Nome Libero');
    await createUser(db, { name: 'Nome Occupato' });
    await expect(rpc(db, admin, `select public.admin_update_roster_entry($1, 'Nome Occupato', null, null)`, [entry]))
      .rejects.toThrow(/già un collega/);
  });

  it('claimed names cannot be edited or deleted from the list', async () => {
    const entry = await add(admin, 'Elena Arancio');
    const pending = await createUser(db, { status: 'pending' });
    await claim(pending, entry);
    await expect(rpc(db, admin, `select public.admin_delete_roster_entry($1)`, [entry])).rejects.toThrow(/Qualcuno ha chiesto/);
    await approve(pending);
    await expect(rpc(db, admin, `select public.admin_delete_roster_entry($1)`, [entry])).rejects.toThrow(/già un profilo/);
    await expect(rpc(db, admin, `select public.admin_update_roster_entry($1, 'Altro Nome', null, null)`, [entry]))
      .rejects.toThrow(/già un profilo/);
  });
});

describe('name lock', () => {
  it('members cannot change their own name, admins can', async () => {
    const user = await createUser(db, { name: 'Fabio Grigi' });
    const save = (name) => rpc(db, user, `select public.update_my_profile($1, null, 'MID', '{}', 'right')`, [name]);
    await save('Fabio Grigi');
    await expect(save('Fabio G.')).rejects.toThrow(/solo un admin/);
    await rpc(db, admin, `select public.admin_set_member_name($1, ' Fabio Grigi Jr ')`, [user]);
    expect((await profileOf(user)).full_name).toBe('Fabio Grigi Jr');
    await expect(rpc(db, user, `select public.admin_set_member_name($1, 'Hack')`, [user])).rejects.toThrow(/riservata agli admin/);
  });

  it('admin_list_members exposes the requested identity to admins only', async () => {
    const entry = await add(admin, 'Gino Celeste');
    const pending = await createUser(db, { status: 'pending' });
    await claim(pending, entry);
    const rows = await rpc(db, admin, `select * from public.admin_list_members()`);
    expect(rows.find((r) => r.id === pending)).toMatchObject({ claim_entry_id: entry, claim_name: 'Gino Celeste' });
    await expect(as(db, pending, () => db.query(`select * from public.admin_list_members()`))).rejects.toThrow(/riservata agli admin/);
  });
});
