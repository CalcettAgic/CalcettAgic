import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;

const ATTRS = {
  pace: 70, shooting: 65, passing: 60, dribbling: 62, defending: 55, physical: 68, stamina: 66, vision: 58,
  gk_reflexes: 40, gk_positioning: 41, gk_handling: 42, gk_diving: 43, gk_kicking: 44, skill_moves: 4, weak_foot: 2,
};
const add = (name) => rpc(db, admin, `select public.admin_add_roster_entry($1, null, null) as id`, [name]).then((r) => r[0].id);
const setAttrs = (caller, id, attrs) => rpc(db, caller, `select public.admin_set_roster_attributes($1, $2::jsonb)`, [id, attrs === null ? null : JSON.stringify(attrs)]);
const entryOf = async (id) => (await rpc(db, admin, `select public.admin_list_roster() as r`))[0].r.find((e) => e.id === id);
const claimAndApprove = async (entry) => {
  const pending = await createUser(db, { status: 'pending' });
  await rpc(db, pending, `select public.claim_roster_entry($1)`, [entry]);
  await rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [pending, entry]);
  return pending;
};
const attrsOf = async (id) => (await db.query(
  `select pace::float, shooting::float, gk_diving::float, skill_moves, weak_foot from public.player_attributes where player_id = $1`, [id])).rows[0];

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
});

describe('roster attributes', () => {
  it('lets only admins set them, validates them like profile attributes, and clears them with null', async () => {
    const entry = await add('Anna Bianchi');
    const member = await createUser(db);
    await expect(setAttrs(member, entry, ATTRS)).rejects.toThrow(/riservata agli admin/);
    await expect(setAttrs(admin, entry, { ...ATTRS, pace: 100 })).rejects.toThrow(/tra 1 e 99/);
    await expect(setAttrs(admin, entry, { ...ATTRS, skill_moves: 6 })).rejects.toThrow(/stelle/);
    const { pace, ...missing } = ATTRS;
    await expect(setAttrs(admin, entry, missing)).rejects.toThrow(/Manca il valore di pace/);
    await expect(setAttrs(admin, '00000000-0000-4000-8000-000000000000', ATTRS)).rejects.toThrow(/Collega non trovato/);
    expect(pace).toBe(70);

    await setAttrs(admin, entry, ATTRS);
    expect((await entryOf(entry)).attributes).toMatchObject({ pace: 70, gk_diving: 43, skill_moves: 4, weak_foot: 2 });
    await setAttrs(admin, entry, null);
    expect((await entryOf(entry)).attributes).toBeNull();
    // Il collega non puo' leggere la tabella dell'elenco.
    expect(await rpc(db, member, `select attributes from public.roster_entries`)).toEqual([]);
  });

  it('gives the profile those ratings, with an admin snapshot in the history, when the identity is confirmed', async () => {
    const entry = await add('Bruno Verdi');
    await setAttrs(admin, entry, ATTRS);
    const profile = await claimAndApprove(entry);
    expect(await attrsOf(profile)).toEqual({ pace: 70, shooting: 65, gk_diving: 43, skill_moves: 4, weak_foot: 2 });
    const history = await db.query(`select reason, changed_by, (attributes ->> 'pace')::float as pace from public.attribute_history where player_id = $1`, [profile]);
    expect(history.rows).toEqual([{ reason: 'admin', changed_by: admin, pace: 70 }]);
    // Da quel momento sono quelle del profilo: l'elenco non si tocca piu'.
    await expect(setAttrs(admin, entry, ATTRS)).rejects.toThrow(/ha già un profilo/);
  });

  it('replaces a default row that has not played, but never overwrites ratings earned in a closed match', async () => {
    const early = await add('Carla Neri');
    await setAttrs(admin, early, ATTRS);
    const first = await createUser(db, { status: 'pending' });
    await db.query(`insert into public.player_attributes (player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
      gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking) values ($1, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50)`, [first]);
    await rpc(db, first, `select public.claim_roster_entry($1)`, [early]);
    await rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [first, early]);
    expect((await attrsOf(first)).pace).toBe(70);

    const played = await add('Dario Gialli');
    await setAttrs(admin, played, ATTRS);
    const second = await createUser(db, { status: 'pending' });
    await db.query(`insert into public.player_attributes (player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
      gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking) values ($1, 57, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50)`, [second]);
    await db.query(`insert into public.attribute_history (player_id, attributes, reason) values ($1, '{}'::jsonb, 'match')`, [second]);
    await rpc(db, second, `select public.claim_roster_entry($1)`, [played]);
    await rpc(db, admin, `select public.admin_set_member_status($1, 'active', $2)`, [second, played]);
    expect((await attrsOf(second)).pace).toBe(57);
  });

  it('leaves the profile as it is when the entry has no ratings', async () => {
    const entry = await add('Elena Rossi');
    const profile = await claimAndApprove(entry);
    expect(await attrsOf(profile)).toBeUndefined();
  });
});
