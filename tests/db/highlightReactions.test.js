import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;
let a;
let b;
let clip;

const FILE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view';
const react = (caller, id, emoji) => rpc(db, caller, `select public.toggle_highlight_reaction($1, $2) as on`, [id, emoji]).then((r) => r[0].on);
const reactions = async () => (await db.query(`select player_id, emoji from public.highlight_reactions where highlight_id = $1 order by emoji`, [clip])).rows;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  a = await createUser(db);
  b = await createUser(db);
  clip = (await rpc(db, admin, `select public.admin_add_highlight('goal', 'Gol', $1, null, $2::uuid[]) as id`, [FILE, [a]]))[0].id;
});

describe('highlight reactions', () => {
  it('toggles a reaction on and off, one per type and per member', async () => {
    expect(await react(a, clip, 'clap')).toBe(true);
    expect(await react(a, clip, 'fire')).toBe(true);
    expect(await react(b, clip, 'clap')).toBe(true);
    expect((await reactions()).map((r) => r.emoji)).toEqual(['clap', 'clap', 'fire']);

    expect(await react(a, clip, 'clap')).toBe(false);
    expect((await reactions()).filter((r) => r.emoji === 'clap')).toEqual([{ player_id: b, emoji: 'clap' }]);
  });

  it('rejects unknown reactions, missing clips and people who are not active members', async () => {
    await expect(react(a, clip, 'poop')).rejects.toThrow(/Reazione non valida/);
    await expect(react(a, clip, null)).rejects.toThrow(/Reazione non valida/);
    await expect(react(a, '00000000-0000-4000-8000-000000000000', 'clap')).rejects.toThrow(/Clip non trovato/);
    const pending = await createUser(db, { status: 'pending' });
    await expect(react(pending, clip, 'clap')).rejects.toThrow();
  });

  it('is readable by active members, never writable directly, and follows the clip when it is deleted', async () => {
    expect((await rpc(db, b, `select emoji from public.highlight_reactions where highlight_id = $1`, [clip])).length).toBeGreaterThan(0);
    await expect(rpc(db, b, `insert into public.highlight_reactions (highlight_id, player_id, emoji) values ($1, $2, 'fire')`, [clip, b]))
      .rejects.toThrow(/permission denied/);
    await expect(rpc(db, b, `delete from public.highlight_reactions where highlight_id = $1`, [clip])).rejects.toThrow(/permission denied/);

    await rpc(db, admin, `select public.admin_delete_highlight($1)`, [clip]);
    expect(await reactions()).toEqual([]);
  });
});
