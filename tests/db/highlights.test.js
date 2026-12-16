import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createMatch, createUser, rpc } from './helpers.js';

let db;
let admin;
let member;
let p1;
let p2;
let matchId;

const FILE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view?usp=sharing';
const add = (caller, { kind = 'goal', title = 'Gol da fuori area', url = FILE, match = null, players = [p1] } = {}) =>
  rpc(db, caller, `select public.admin_add_highlight($1::public.highlight_kind, $2, $3, $4, $5::uuid[]) as id`,
    [kind, title, url, match, players]).then((r) => r[0].id);

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, { role: 'admin' });
  member = await createUser(db);
  p1 = await createUser(db, { name: 'Giocatore Uno' });
  p2 = await createUser(db, { name: 'Giocatore Due' });
  ({ id: matchId } = await createMatch(db, member));
});

describe('highlights', () => {
  it('only admins add, and the link must be a Google Drive file: only the id is stored', async () => {
    await expect(add(member)).rejects.toThrow(/riservata agli admin/);

    const id = await add(admin);
    const row = (await db.query(`select kind, title, drive_file_id from public.highlights where id = $1`, [id])).rows[0];
    expect(row).toEqual({ kind: 'goal', title: 'Gol da fuori area', drive_file_id: '1AbCdEfGhIjKlMnOp-_Q' });

    for (const ok of [
      'https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp-_Q',
      'https://drive.google.com/open?usp=sharing&id=1AbCdEfGhIjKlMnOp-_Q',
      'https://drive.google.com/file/u/0/d/1AbCdEfGhIjKlMnOp-_Q/view',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp-_Q/preview',
      'https://drive.google.com/a/azienda.it/file/d/1AbCdEfGhIjKlMnOp-_Q/view',
    ]) {
      await add(admin, { url: ok });
    }
    for (const bad of [
      'http://drive.google.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view',
      'https://evil.example.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view',
      'https://drive.google.com.evil.example.com/file/d/1AbCdEfGhIjKlMnOp-_Q/view',
      'javascript:alert(1)',
      'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp-_Q',
      'https://drive.google.com/open?x=https://evil.example.com&idx=1AbCdEfGhIjKlMnOp-_Q',
      'https://drive.google.com/file/d/short/view',
      'https://youtu.be/dQw4w9WgXcQ',
      '',
    ]) {
      await expect(add(admin, { url: bad })).rejects.toThrow(/link di un file di Google Drive/);
    }
  });

  it('validates title, players and match, and needs at least a player or a match', async () => {
    await expect(add(admin, { title: 'x' })).rejects.toThrow(/titolo/);
    await expect(add(admin, { players: [] })).rejects.toThrow(/almeno un giocatore o una partita/);
    await expect(add(admin, { players: [p1, p1] })).rejects.toThrow(/più volte/);
    await expect(add(admin, { players: ['00000000-0000-0000-0000-00000000ffff'] })).rejects.toThrow(/non valido/);
    const pending = await createUser(db, { status: 'pending' });
    await expect(add(admin, { players: [pending] })).rejects.toThrow(/non valido/);
    await expect(add(admin, { players: [p1], match: '00000000-0000-0000-0000-00000000ffff' })).rejects.toThrow(/Partita non trovata/);
    await expect(add(admin, { kind: 'nope' })).rejects.toThrow();

    // Senza giocatori va bene se c'è la partita.
    await add(admin, { players: [], match: matchId, kind: 'play' });
  });

  it('is readable by active members only, never writable directly, and the admin can edit and delete', async () => {
    const id = await add(admin, { players: [p1, p2], match: matchId, kind: 'save', title: 'Parata incredibile' });

    const seen = await rpc(db, member, `select h.title, (select count(*)::int from public.highlight_players hp where hp.highlight_id = h.id) as n
      from public.highlights h where h.id = $1`, [id]);
    expect(seen[0]).toEqual({ title: 'Parata incredibile', n: 2 });

    const pending = await createUser(db, { status: 'pending' });
    expect(await rpc(db, pending, `select * from public.highlights`)).toEqual([]);
    await expect(rpc(db, member, `insert into public.highlights (kind, title, drive_file_id) values ('goal', 'Hack', '1AbCdEfGhIjKlMn')`))
      .rejects.toThrow(/permission denied/);
    await expect(rpc(db, member, `delete from public.highlights where id = $1`, [id])).rejects.toThrow(/permission denied/);

    await rpc(db, admin, `select public.admin_update_highlight($1, 'play', 'Dribbling', $2, null, $3::uuid[])`,
      [id, 'https://drive.google.com/file/d/ZyXwVuTsRqPoNmLk-_1/view', [p2]]);
    const updated = (await db.query(`select kind, title, drive_file_id, match_id from public.highlights where id = $1`, [id])).rows[0];
    expect(updated).toEqual({ kind: 'play', title: 'Dribbling', drive_file_id: 'ZyXwVuTsRqPoNmLk-_1', match_id: null });
    const tagged = await db.query(`select player_id from public.highlight_players where highlight_id = $1`, [id]);
    expect(tagged.rows.map((r) => r.player_id)).toEqual([p2]);

    await expect(rpc(db, member, `select public.admin_delete_highlight($1)`, [id])).rejects.toThrow(/riservata agli admin/);
    await rpc(db, admin, `select public.admin_delete_highlight($1)`, [id]);
    await expect(rpc(db, admin, `select public.admin_delete_highlight($1)`, [id])).rejects.toThrow(/non trovato/);
  });

  it('tags disappear with the player, and the highlight stays when the match is deleted', async () => {
    const gone = await createUser(db, { name: 'Ex Giocatore' });
    const { id: m } = await createMatch(db, member);
    const id = await add(admin, { players: [gone], match: m });
    await db.query(`delete from public.profiles where id = $1`, [gone]);
    expect((await db.query(`select count(*)::int as n from public.highlight_players where highlight_id = $1`, [id])).rows[0].n).toBe(0);
    await db.query(`delete from public.matches where id = $1`, [m]);
    expect((await db.query(`select match_id from public.highlights where id = $1`, [id])).rows[0].match_id).toBeNull();
  });
});

describe('video della partita', () => {
  it('only admins set the Drive folder, and only a Drive folder link is accepted', async () => {
    const folder = 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp-_Q?usp=sharing';
    await expect(rpc(db, member, `select public.admin_set_match_video($1, $2)`, [matchId, folder])).rejects.toThrow(/riservata agli admin/);
    await expect(rpc(db, admin, `select public.admin_set_match_video($1, $2)`, [matchId, FILE])).rejects.toThrow(/cartella/);
    await expect(rpc(db, admin, `select public.admin_set_match_video($1, 'https://evil.example.com/drive/folders/1AbCdEfGhIjKlMn')`, [matchId]))
      .rejects.toThrow(/cartella/);

    await rpc(db, admin, `select public.admin_set_match_video($1, $2)`, [matchId, folder]);
    const read = () => db.query(`select folder_id from public.match_videos where match_id = $1`, [matchId]).then((r) => r.rows[0]?.folder_id ?? null);
    expect(await read()).toBe('1AbCdEfGhIjKlMnOp-_Q');
    await rpc(db, admin, `select public.admin_set_match_video($1, '')`, [matchId]);
    expect(await read()).toBeNull();
    await expect(rpc(db, admin, `select public.admin_set_match_video('00000000-0000-0000-0000-00000000ffff', $1)`, [folder])).rejects.toThrow(/non trovata/);
  });
});
