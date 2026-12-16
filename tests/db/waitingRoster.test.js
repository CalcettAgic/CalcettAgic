import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
});

const add = (name, role = 'MID') => rpc(db, admin, `select public.admin_add_roster_entry($1, $2, null) as id`, [name, role]).then((r) => r[0].id);
const waiting = (caller) => rpc(db, caller, `select public.list_waiting_roster() as l`).then((r) => r[0].l);

describe('list_waiting_roster', () => {
  it('lists the colleagues who have not signed in yet, for every active member, with no emails', async () => {
    const anna = await add('Anna Bianchi', 'FWD');
    await add('Bruno Verdi');
    const list = await waiting(member);
    expect(list.map((e) => e.full_name)).toEqual(['Anna Bianchi', 'Bruno Verdi']);
    expect(list[0]).toMatchObject({ id: anna, preferred_role: 'FWD', champion_theme: expect.any(String) });
    expect(Object.keys(list[0]).sort()).toEqual(['attributes', 'champion_path', 'champion_theme', 'foot', 'full_name', 'id', 'preferred_role']);
    expect(JSON.stringify(list)).not.toContain('@');
  });

  it('drops a colleague once the admin confirmed who they are, and does not reveal pending requests', async () => {
    const carla = await add('Carla Neri');
    const pending = await createUser(db, { status: 'pending' });
    await rpc(db, pending, `select public.claim_roster_entry($1)`, [carla]);
    expect((await waiting(member)).map((e) => e.full_name)).toContain('Carla Neri');
    expect(JSON.stringify(await waiting(member))).not.toContain(pending);

    await rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [pending, carla]);
    expect((await waiting(member)).map((e) => e.full_name)).not.toContain('Carla Neri');
  });

  it('is closed to people who are not active members', async () => {
    const pending = await createUser(db, { status: 'pending' });
    await expect(waiting(pending)).rejects.toThrow(/membri attivi/);
  });
});
