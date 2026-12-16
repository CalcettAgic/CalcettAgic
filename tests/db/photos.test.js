import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;
let viewer;
let matchId;

const uuid = (n) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, '0')}`;
const upload = (caller, name) => rpc(db, caller, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [name]);
const uploadPair = async (id) => {
  await upload(admin, `${matchId}/${id}.jpg`);
  await upload(admin, `${matchId}/${id}_t.jpg`);
};
const add = (caller, id, caption = null, match = matchId) =>
  rpc(db, caller, `select public.admin_add_match_photo($1, $2, $3)`, [id, match, caption]);

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
  viewer = await createUser(db, { status: 'pending' });
  await rpc(db, admin, `select public.admin_set_viewer($1)`, [viewer]);
  ({ id: matchId } = await createMatch(db, member));
});

describe('photos storage', () => {
  it('is a private JPEG-only bucket: only admins write, only full members read, viewers see nothing', async () => {
    const bucket = (await db.query(`select public, file_size_limit::int as size, allowed_mime_types from storage.buckets where id = 'photos'`)).rows[0];
    expect(bucket).toEqual({ public: false, size: 2097152, allowed_mime_types: ['image/jpeg'] });

    await expect(upload(member, `${matchId}/${uuid(1)}.jpg`)).rejects.toThrow(/row-level security/);
    await expect(upload(admin, 'cartella/foto.jpg')).rejects.toThrow(/row-level security/);
    await upload(admin, `${matchId}/${uuid(1)}.jpg`);

    expect((await rpc(db, member, `select name from storage.objects where bucket_id = 'photos'`)).length).toBe(1);
    expect((await rpc(db, viewer, `select name from storage.objects where bucket_id = 'photos'`)).length).toBe(0);
    await rpc(db, member, `delete from storage.objects where bucket_id = 'photos'`);
    expect((await db.query(`select count(*)::int as n from storage.objects where bucket_id = 'photos'`)).rows[0].n).toBe(1);
  });
});

describe('match photos', () => {
  it('only admins add a photo, and only when both the file and the thumbnail are in the archive', async () => {
    await expect(add(member, uuid(10))).rejects.toThrow(/riservata agli admin/);
    await expect(add(admin, uuid(10))).rejects.toThrow(/File non trovati/);
    await upload(admin, `${matchId}/${uuid(10)}.jpg`);
    await expect(add(admin, uuid(10))).rejects.toThrow(/File non trovati/);
    await upload(admin, `${matchId}/${uuid(10)}_t.jpg`);
    await expect(add(admin, uuid(10), 'x'.repeat(141))).rejects.toThrow(/140/);
    await expect(add(admin, uuid(10), null, uuid(999))).rejects.toThrow(/Partita non trovata/);

    await add(admin, uuid(10), '  Il gol di Mario  ');
    const row = (await db.query(`select caption, created_by from public.match_photos where id = $1`, [uuid(10)])).rows[0];
    expect(row).toEqual({ caption: 'Il gol di Mario', created_by: admin });
    await expect(add(admin, uuid(10))).rejects.toThrow(/duplicate key/);
  });

  it('shows the list to full members only, and lets only admins edit the caption or delete', async () => {
    await uploadPair(uuid(20));
    await add(admin, uuid(20));
    expect((await rpc(db, member, `select id from public.match_photos where match_id = $1`, [matchId])).length).toBeGreaterThanOrEqual(1);
    expect(await rpc(db, viewer, `select id from public.match_photos`)).toEqual([]);

    await expect(rpc(db, member, `select public.admin_set_photo_caption($1, 'ciao')`, [uuid(20)])).rejects.toThrow(/riservata agli admin/);
    await rpc(db, admin, `select public.admin_set_photo_caption($1, ' Festa finale ')`, [uuid(20)]);
    expect((await db.query(`select caption from public.match_photos where id = $1`, [uuid(20)])).rows[0].caption).toBe('Festa finale');
    await rpc(db, admin, `select public.admin_set_photo_caption($1, '')`, [uuid(20)]);
    expect((await db.query(`select caption from public.match_photos where id = $1`, [uuid(20)])).rows[0].caption).toBeNull();

    await expect(rpc(db, member, `select public.admin_delete_match_photo($1)`, [uuid(20)])).rejects.toThrow(/riservata agli admin/);
    expect((await rpc(db, admin, `select public.admin_delete_match_photo($1) as m`, [uuid(20)]))[0].m).toBe(matchId);
    await expect(rpc(db, admin, `select public.admin_delete_match_photo($1)`, [uuid(20)])).rejects.toThrow(/non trovata/);
  });

  it('caps a match at 150 photos and goes away with the match', async () => {
    const { id: other } = await createMatch(db, member);
    for (let i = 0; i < 150; i += 1) {
      await db.query(`insert into public.match_photos (id, match_id) values (gen_random_uuid(), $1)`, [other]);
    }
    const id = uuid(30);
    await db.query(`insert into storage.objects (bucket_id, name) values ('photos', $1), ('photos', $2)`, [`${other}/${id}.jpg`, `${other}/${id}_t.jpg`]);
    await expect(add(admin, id, null, other)).rejects.toThrow(/massimo 150/);

    await db.query(`delete from public.matches where id = $1`, [other]);
    expect((await db.query(`select count(*)::int as n from public.match_photos where match_id = $1`, [other])).rows[0].n).toBe(0);
  });

  it('is part of the backup', async () => {
    const data = (await rpc(db, admin, `select public.admin_export_data() as d`))[0].d;
    expect(Array.isArray(data.match_photos)).toBe(true);
    expect(Array.isArray(data.match_videos)).toBe(true);
  });
});
