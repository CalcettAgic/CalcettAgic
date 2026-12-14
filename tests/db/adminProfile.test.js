import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;
let target;

const pgArray = (items) => `{${items.join(',')}}`;
const pick = (v, key, fallback) => (key in v ? v[key] : fallback);
const edit = (caller, who, v = {}) => rpc(db, caller,
  `select public.admin_update_profile($1, $2, $3, $4, $5::public.player_role, $6::public.player_role[], $7::public.preferred_foot)`,
  [who, pick(v, 'name', 'Nuovo Nome'), pick(v, 'nick', 'Nick'), pick(v, 'tag', 'Una frase'), pick(v, 'role', 'MID'),
    pgArray(pick(v, 'secondary', ['DEF', 'MID'])), pick(v, 'foot', 'left')]);
const row = async (id) => (await db.query(
  `select full_name, nickname, tagline, preferred_role, secondary_roles::text[] as secondary_roles, foot from public.profiles where id = $1`, [id])).rows[0];

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
  target = await createUser(db, { name: 'Giocatore Originale' });
});

describe('admin_update_profile', () => {
  it('lets an admin edit every field of another active player, and not a normal member', async () => {
    await expect(edit(member, target)).rejects.toThrow(/riservata agli admin/);
    expect((await row(target)).full_name).toBe('Giocatore Originale');

    await edit(admin, target);
    expect(await row(target)).toEqual({
      full_name: 'Nuovo Nome', nickname: 'Nick', tagline: 'Una frase', preferred_role: 'MID', secondary_roles: ['DEF'], foot: 'left',
    });
    // Vuoto = nessun valore (nickname, frase, ruolo, piede).
    await edit(admin, target, { nick: '  ', tag: '', role: null, foot: null, secondary: [] });
    expect(await row(target)).toMatchObject({ nickname: null, tagline: null, preferred_role: null, foot: null, secondary_roles: [] });
  });

  it('keeps the same rules as the normal profile: unique nickname, name and tagline limits', async () => {
    const other = await createUser(db, { name: 'Altro Giocatore' });
    await edit(admin, other, { nick: 'Unico' });
    await expect(edit(admin, target, { nick: ' unico ' })).rejects.toThrow(/già usato/);
    await expect(edit(admin, other, { nick: 'Unico' })).resolves.toBeDefined();
    await expect(edit(admin, target, { name: 'x' })).rejects.toThrow(/tra 2 e 100/);
    await expect(edit(admin, target, { nick: 'n'.repeat(31) })).rejects.toThrow(/30 caratteri/);
    await expect(edit(admin, target, { tag: 'a' })).rejects.toThrow(/tra 2 e 40/);
    await expect(edit(admin, target, { tag: 'riga\nsu due' })).rejects.toThrow(/una sola riga/);
  });

  it('works on the admin themselves and only on active players', async () => {
    await edit(admin, admin, { name: 'Admin Rinominato' });
    expect((await row(admin)).full_name).toBe('Admin Rinominato');
    const pending = await createUser(db, { status: 'pending' });
    await expect(edit(admin, pending)).rejects.toThrow(/non trovato o non attivo/);
    await expect(edit(admin, '00000000-0000-0000-0000-00000000ffff')).rejects.toThrow(/non trovato o non attivo/);
  });
});
