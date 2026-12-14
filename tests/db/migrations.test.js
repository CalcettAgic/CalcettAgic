import { describe, expect, it } from 'vitest';
import { applyMigrationsFrom, createDb, createUser, rpc } from './helpers.js';

describe('migration 0005 on existing data', () => {
  it('keeps the nickname of the oldest profile when duplicates already exist', async () => {
    const db = await createDb({ stopBefore: '0005' });
    const first = await createUser(db);
    const second = await createUser(db);
    await db.query(`update public.profiles set created_at = now() - interval '1 day' where id = $1`, [first]);
    await rpc(db, first, `select public.update_my_profile('Primo Utente', 'Bomber', 'MID', '{}', 'right')`);
    await rpc(db, second, `select public.update_my_profile('Secondo Utente', ' bomber ', 'MID', '{}', 'right')`);

    await applyMigrationsFrom(db, '0005');

    const { rows } = await db.query(`select id, nickname from public.profiles where id in ($1, $2)`, [first, second]);
    expect(rows.find((r) => r.id === first).nickname).toBe('Bomber');
    expect(rows.find((r) => r.id === second).nickname).toBeNull();
  });
});
