import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
});

describe('admin_export_data', () => {
  it('is for admins only', async () => {
    await expect(rpc(db, member, `select public.admin_export_data()`)).rejects.toThrow(/riservata agli admin/);
  });

  it('exports the data that matters, with no emails, single votes or Gmail permissions', async () => {
    const { id } = await createMatch(db, member);
    await rpc(db, member, `select public.set_attendance($1, 'yes')`, [id]);
    await db.query(`insert into private.gmail_grants (profile_id, email, token_cipher) values ($1, 'secret@gmail.test', 'v1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb')`, [admin]);

    const [{ d }] = await rpc(db, admin, `select public.admin_export_data() as d`);
    expect(d.app).toBe('CalcettAgic');
    expect(d.matches.map((m) => m.id)).toContain(id);
    expect(d.attendances).toEqual([expect.objectContaining({ match_id: id, player_id: member, status: 'confirmed' })]);
    expect(d.profiles.map((p) => p.id).sort()).toEqual([admin, member].sort());
    for (const key of ['roster_entries', 'venues', 'match_teams', 'player_attributes', 'attribute_history', 'highlights', 'notification_settings']) {
      expect(Array.isArray(d[key])).toBe(true);
    }
    expect(d.notification_settings).toHaveLength(4);

    const text = JSON.stringify(d);
    expect(text).not.toContain('@example.com');
    expect(text).not.toContain('secret@gmail.test');
    expect(text).not.toContain('token_cipher');
    for (const key of ['ratings', 'mvp_votes', 'match_feedback', 'gmail_grants']) expect(d).not.toHaveProperty(key);
  });
});
