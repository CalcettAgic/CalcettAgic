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

describe('accept_admin_terms', () => {
  const accept = (caller, version) => rpc(db, caller, `select public.accept_admin_terms($1)`, [version]);
  const mine = (caller) => rpc(db, caller, `select version from public.admin_acceptances order by version`);

  it('records the acceptance of an admin once per version, and only their own rows are visible', async () => {
    expect(await mine(admin)).toEqual([]);
    await accept(admin, 1);
    await accept(admin, 1);
    await accept(admin, 2);
    expect(await mine(admin)).toEqual([{ version: 1 }, { version: 2 }]);

    const other = await createUser(db, { role: 'admin' });
    expect(await mine(other)).toEqual([]);
    expect(await mine(member)).toEqual([]);
  });

  it('refuses non-admins and invalid versions', async () => {
    await expect(accept(member, 1)).rejects.toThrow(/riservata agli admin/);
    await expect(accept(admin, 0)).rejects.toThrow(/Versione non valida/);
    await expect(accept(admin, null)).rejects.toThrow(/Versione non valida/);
    await expect(rpc(db, member, `insert into public.admin_acceptances (profile_id, version) values ($1, 1)`, [member])).rejects.toThrow(/permission denied/);
  });
});
