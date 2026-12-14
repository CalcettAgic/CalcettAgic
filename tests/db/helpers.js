import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'supabase', 'migrations');

// Stub minimo dell'ambiente Supabase: schema auth, auth.uid() dal claim JWT, ruoli anon/authenticated.
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  -- Storage di Supabase (solo la parte che usano le migrazioni): bucket e oggetti, con RLS attiva come nel servizio vero.
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`;

// stopBefore: nome del primo file di migrazione da NON applicare (per testare dati esistenti).
export async function createDb({ stopBefore } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of migrationFiles()) {
    if (stopBefore && file >= stopBefore) break;
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  return db;
}

export async function applyMigrationsFrom(db, first) {
  for (const file of migrationFiles().filter((f) => f >= first)) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
}

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

let userCounter = 0;

export async function createUser(db, { status = 'active', role = 'user', name } = {}) {
  userCounter += 1;
  const id = `00000000-0000-0000-0000-${String(userCounter).padStart(12, '0')}`;
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, `user${userCounter}@example.com`, { full_name: name || `User ${userCounter}` }],
  );
  await db.query(`update public.profiles set status = $2, app_role = $3 where id = $1`, [id, status, role]);
  return id;
}

// Esegue fn come utente autenticato (ruolo + claim JWT), poi torna superuser.
export async function as(db, userId, fn) {
  await db.exec(`set role authenticated`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

export async function rpc(db, userId, sql, params = []) {
  return as(db, userId, async () => (await db.query(sql, params)).rows);
}

export async function createMatch(db, organizerId, { playersPerTeam = 5, hoursAhead = 48, deadlineHoursAhead = 24 } = {}) {
  const [{ id: venueId }] = await rpc(db, organizerId,
    `select public.create_venue($1, 'Via Test 1', null) as id`, [`Campo ${Math.random().toString(36).slice(2, 8)}`]);
  const [{ id }] = await rpc(db, organizerId,
    `select public.create_match($1, now() + make_interval(hours => $2), now() + make_interval(hours => $2 + 1),
       now() + make_interval(hours => $3), $4, null) as id`,
    [venueId, hoursAhead, deadlineHoursAhead, playersPerTeam]);
  return { id, venueId };
}

export async function attendance(db, matchId) {
  const { rows } = await db.query(
    `select player_id, status from public.attendances where match_id = $1 order by status, waitlist_pos nulls last`,
    [matchId]);
  return rows;
}
