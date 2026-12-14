import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, createUser } from './helpers.js';

const DIR = join(import.meta.dirname, '..', '..', 'supabase', 'test-data');
const script = (name) => readFileSync(join(DIR, name), 'utf8');

let db;
beforeAll(async () => {
  db = await createDb();
});

const testUsers = async () => (await db.query(
  `select count(*)::int as n from auth.users where email like 'test.agic+%@example.invalid'`)).rows[0].n;

describe('script dati di prova', () => {
  it('crea giocatori finti e una partita chiusa che aggiorna le caratteristiche, e poi si pulisce senza toccare i dati veri', async () => {
    const real = await createUser(db, { name: 'Persona Vera' });

    await db.exec(script('01_crea_partita_di_prova.sql'));
    expect(await testUsers()).toBe(9);

    const match = (await db.query(
      `select score_a, score_b, finalized_at is not null as closed, mvp_id from public.matches where notes = 'Partita di prova'`)).rows;
    expect(match).toHaveLength(1);
    expect(match[0]).toMatchObject({ score_a: 6, score_b: 2, closed: true });

    const attrs = async (name) => (await db.query(
      `select a.shooting::float as s, a.defending::float as d from public.player_attributes a
       join public.profiles p on p.id = a.player_id where p.full_name = $1`, [`[TEST] ${name}`])).rows[0];
    const history = await db.query(
      `select count(*)::int as n from public.attribute_history h join public.profiles p on p.id = h.player_id
       where h.reason = 'match' and p.full_name like '[TEST] %'`);
    // Tutti e 8 prendono almeno il bonus di presenza.
    expect(history.rows[0].n).toBe(8);
    // Paolo (parte da 56, voti 9 e 3 gol) arriva al limite di +2; Davide (parte da 65, voti 5) scende.
    expect((await attrs('Paolo Neri')).s).toBe(58);
    expect((await attrs('Davide Viola')).s).toBeLessThan(65);

    // Rilanciandolo si riusano gli stessi giocatori e si aggiunge una partita.
    await db.exec(script('01_crea_partita_di_prova.sql'));
    expect(await testUsers()).toBe(9);
    expect((await db.query(`select count(*)::int as n from public.matches where notes = 'Partita di prova'`)).rows[0].n).toBe(2);

    await db.exec(script('02_pulisci_dati_di_prova.sql'));
    expect(await testUsers()).toBe(0);
    expect((await db.query(`select count(*)::int as n from public.matches`)).rows[0].n).toBe(0);
    expect((await db.query(`select count(*)::int as n from public.profiles where id = $1`, [real])).rows[0].n).toBe(1);
  });
});
