import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;
let other;

const UUID = '0a1b2c3d-1111-4222-8333-444455556666';
const pathFor = (id, file = UUID) => `${id}/${file}.png`;
const upload = (caller, name) => rpc(db, caller, `insert into storage.objects (bucket_id, name) values ('champions', $1)`, [name]);
const champion = async (id) => (await db.query(`select champion_path, champion_theme from public.profiles where id = $1`, [id])).rows[0];

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
  other = await createUser(db);
});

describe('champions storage', () => {
  it('creates a PNG-only bucket limited to 2 MB, writable by admins only', async () => {
    const bucket = (await db.query(`select public, file_size_limit::int as size, allowed_mime_types from storage.buckets where id = 'champions'`)).rows[0];
    expect(bucket).toEqual({ public: true, size: 2097152, allowed_mime_types: ['image/png'] });

    await upload(admin, pathFor(member));
    await expect(upload(member, pathFor(other))).rejects.toThrow(/row-level security/);
    const seen = await rpc(db, member, `select name from storage.objects where bucket_id = 'champions'`);
    expect(seen.map((r) => r.name)).toEqual([pathFor(member)]);
    // I membri non cancellano né sostituiscono file.
    await rpc(db, member, `delete from storage.objects where bucket_id = 'champions'`);
    expect((await db.query(`select count(*)::int as n from storage.objects where bucket_id = 'champions'`)).rows[0].n).toBe(1);
  });
});

describe('admin_set_champion', () => {
  it('links an uploaded file to the player, only for admins and only with a valid path', async () => {
    await expect(rpc(db, member, `select public.admin_set_champion($1, $2)`, [member, pathFor(member)])).rejects.toThrow(/riservata agli admin/);
    // Il percorso deve stare nella cartella del giocatore e rispettare il formato.
    await expect(rpc(db, admin, `select public.admin_set_champion($1, $2)`, [member, pathFor(other)])).rejects.toThrow(/Percorso/);
    await expect(rpc(db, admin, `select public.admin_set_champion($1, $2)`, [member, `${member}/../x.png`])).rejects.toThrow(/Percorso/);
    await expect(rpc(db, admin, `select public.admin_set_champion($1, $2)`, [member, `${member}/${UUID}.jpg`])).rejects.toThrow(/Percorso/);
    // Il file deve esistere davvero.
    await expect(rpc(db, admin, `select public.admin_set_champion($1, $2)`, [other, pathFor(other)])).rejects.toThrow(/File non trovato/);

    await rpc(db, admin, `select public.admin_set_champion($1, $2)`, [member, pathFor(member)]);
    expect((await champion(member)).champion_path).toBe(pathFor(member));
    await rpc(db, admin, `select public.admin_set_champion($1, null)`, [member]);
    expect((await champion(member)).champion_path).toBeNull();

    const pending = await createUser(db, { status: 'pending' });
    await expect(rpc(db, admin, `select public.admin_set_champion($1, null)`, [pending])).rejects.toThrow(/non trovato o non attivo/);
  });

  it('rejects a path that bypasses the profile constraint', async () => {
    await expect(db.query(`update public.profiles set champion_path = 'https://evil.example.com/x.png' where id = $1`, [member]))
      .rejects.toThrow(/check constraint/);
  });
});

describe('set_champion_theme', () => {
  it('lets a player pick their own theme, an admin anyone\'s, and nothing outside the four themes', async () => {
    expect((await champion(member)).champion_theme).toBe('nerazzurro');
    await rpc(db, member, `select public.set_champion_theme($1, 'campo')`, [member]);
    expect((await champion(member)).champion_theme).toBe('campo');
    await expect(rpc(db, member, `select public.set_champion_theme($1, 'azzurro')`, [other])).rejects.toThrow(/solo il tema della tua carta/);
    await rpc(db, admin, `select public.set_champion_theme($1, 'rossonero')`, [other]);
    expect((await champion(other)).champion_theme).toBe('rossonero');
    await expect(rpc(db, member, `select public.set_champion_theme($1, 'oro')`, [member])).rejects.toThrow(/Tema non valido/);
    await expect(rpc(db, member, `select public.set_champion_theme($1, null)`, [member])).rejects.toThrow(/Tema non valido/);
  });

  it('still accepts the themes stored by the database (the site no longer offers a choice), and rejects anything else', async () => {
    const themes = ['nerazzurro', 'rossonero', 'azzurro', 'bianconero', 'giallorosso', 'biancoceleste', 'viola', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'campo'];
    for (const theme of themes) {
      await rpc(db, member, `select public.set_champion_theme($1, $2)`, [member, theme]);
      expect((await champion(member)).champion_theme).toBe(theme);
    }
    await expect(db.query(`update public.profiles set champion_theme = 'oro' where id = $1`, [member])).rejects.toThrow(/check constraint/);
  });
});
