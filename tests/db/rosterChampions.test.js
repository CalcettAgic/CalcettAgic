import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;

const UUID = '0a1b2c3d-1111-4222-8333-444455556666';
const UUID2 = '0a1b2c3d-1111-4222-8333-444455556667';
const pathFor = (id, file = UUID) => `${id}/${file}.png`;
const upload = (name) => rpc(db, admin, `insert into storage.objects (bucket_id, name) values ('champions', $1)`, [name]);
const add = (name) => rpc(db, admin, `select public.admin_add_roster_entry($1, null, null) as id`, [name]).then((r) => r[0].id);
const entryOf = async (id) => (await rpc(db, admin, `select public.admin_list_roster() as r`))[0].r.find((e) => e.id === id);
const setChampion = (id, path) => rpc(db, admin, `select public.admin_set_roster_champion($1, $2)`, [id, path]);
const profileChampion = async (id) => (await db.query(`select champion_path, champion_theme from public.profiles where id = $1`, [id])).rows[0];
const claimAndApprove = async (entry) => {
  const pending = await createUser(db, { status: 'pending' });
  await rpc(db, pending, `select public.claim_roster_entry($1)`, [entry]);
  await rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [pending, entry]);
  return pending;
};

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
});

describe('roster champions', () => {
  it('lets only admins set the champion and the theme of a roster entry, with the same path checks as profiles', async () => {
    const entry = await add('Anna Bianchi');
    const member = await createUser(db);
    await expect(rpc(db, member, `select public.admin_set_roster_champion($1, null)`, [entry])).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, member, `select public.admin_set_roster_theme($1, 'campo')`, [entry])).rejects.toThrow(/riservata agli admin/);

    await expect(setChampion(entry, pathFor(entry))).rejects.toThrow(/File non trovato/);
    await upload(pathFor(entry));
    await expect(setChampion(entry, pathFor(member))).rejects.toThrow(/Percorso/);
    await expect(setChampion(entry, `${entry}/${UUID}.jpg`)).rejects.toThrow(/Percorso/);
    await setChampion(entry, pathFor(entry));
    await rpc(db, admin, `select public.admin_set_roster_theme($1, 'giallorosso')`, [entry]);
    expect(await entryOf(entry)).toMatchObject({ champion_path: pathFor(entry), champion_theme: 'giallorosso', state: 'free' });
    await expect(rpc(db, admin, `select public.admin_set_roster_theme($1, 'oro')`, [entry])).rejects.toThrow(/Tema non valido/);

    await setChampion(entry, null);
    expect((await entryOf(entry)).champion_path).toBeNull();
    await expect(setChampion('00000000-0000-4000-8000-000000000000', null)).rejects.toThrow(/Collega non trovato/);
  });

  it('moves the champion to the profile when the identity is confirmed, and back to the entry when it is released', async () => {
    const entry = await add('Bruno Verdi');
    await upload(pathFor(entry));
    await setChampion(entry, pathFor(entry));
    await rpc(db, admin, `select public.admin_set_roster_theme($1, 'viola')`, [entry]);

    const profile = await claimAndApprove(entry);
    expect(await profileChampion(profile)).toEqual({ champion_path: pathFor(entry), champion_theme: 'viola' });
    // Da quel momento il segnaposto non si tocca piu': la carta e' sul profilo.
    expect(await entryOf(entry)).toMatchObject({ champion_path: null, state: 'claimed' });
    await expect(setChampion(entry, null)).rejects.toThrow(/ha già un profilo/);
    await expect(rpc(db, admin, `select public.admin_set_roster_theme($1, 'campo')`, [entry])).rejects.toThrow(/ha già un profilo/);

    await rpc(db, admin, `select public.admin_release_roster_entry($1, $2)`, [entry, profile]);
    expect(await profileChampion(profile)).toMatchObject({ champion_path: null });
    expect(await entryOf(entry)).toMatchObject({ champion_path: pathFor(entry), champion_theme: 'viola', state: 'free' });
  });

  it('keeps the profile as it is when the entry has no champion, and does not overwrite a theme in that case', async () => {
    const entry = await add('Carla Neri');
    await rpc(db, admin, `select public.admin_set_roster_theme($1, 'granata')`, [entry]);
    const profile = await claimAndApprove(entry);
    expect(await profileChampion(profile)).toEqual({ champion_path: null, champion_theme: 'nerazzurro' });
  });

  it('rejects a path that bypasses the column constraint', async () => {
    const entry = await add('Dario Gialli');
    await expect(db.query(`update public.roster_entries set champion_path = 'https://evil.example.com/x.png' where id = $1`, [entry]))
      .rejects.toThrow(/check constraint/);
    await upload(pathFor(entry, UUID2));
  });
});
