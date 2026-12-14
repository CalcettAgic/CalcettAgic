-- AGIC FOOTBALL CLUB - Step 1: profilo giocatore, campi, partite, presenze, lista d'attesa (manuale).
-- Regola: il client non scrive mai direttamente su venues/matches/attendances. Tutte le scritture
-- passano da RPC SECURITY DEFINER che bloccano prima il profilo del chiamante (FOR SHARE) e poi
-- la riga della partita (FOR UPDATE), e ricontrollano stato, orari e capienza.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- profilo giocatore
create type public.player_role as enum ('GK', 'DEF', 'MID', 'FWD');
create type public.preferred_foot as enum ('right', 'left', 'both');

alter table public.profiles
  add column nickname text check (nickname is null or char_length(nickname) between 1 and 30),
  add column preferred_role public.player_role,
  add column secondary_roles public.player_role[] not null default '{}',
  add column foot public.preferred_foot;

-- ---------------------------------------------------------------- tabelle
create type public.match_status as enum ('scheduled', 'cancelled');
create type public.attendance_status as enum ('confirmed', 'waitlist', 'maybe', 'declined');

create table public.venues (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 80),
  address    text check (address is null or char_length(address) <= 200),
  maps_url   text check (maps_url is null or (maps_url like 'https://%' and char_length(maps_url) <= 500)),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index venues_name_key on public.venues (lower(btrim(name)));

create table public.matches (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null references public.venues (id),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  rsvp_deadline    timestamptz not null,
  players_per_team smallint not null check (players_per_team between 2 and 11),
  notes            text check (notes is null or char_length(notes) <= 1000),
  status           public.match_status not null default 'scheduled',
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (rsvp_deadline <= starts_at and starts_at < ends_at)
);
create index matches_starts_at_idx on public.matches (starts_at);

create sequence public.waitlist_seq;

create table public.attendances (
  match_id     uuid not null references public.matches (id) on delete cascade,
  player_id    uuid not null references public.profiles (id) on delete cascade,
  status       public.attendance_status not null,
  waitlist_pos bigint,
  updated_at   timestamptz not null default now(),
  primary key (match_id, player_id),
  check ((status = 'waitlist') = (waitlist_pos is not null))
);
create index attendances_player_idx on public.attendances (player_id);

-- ---------------------------------------------------------------- RLS: sola lettura per membri attivi
alter table public.venues enable row level security;
alter table public.matches enable row level security;
alter table public.attendances enable row level security;

revoke all on public.venues, public.matches, public.attendances from anon, authenticated;
revoke all on sequence public.waitlist_seq from anon, authenticated;
grant select on public.venues, public.matches, public.attendances to authenticated;

create policy venues_select on public.venues
  for select to authenticated using ((select public.is_active_member()));
create policy matches_select on public.matches
  for select to authenticated using ((select public.is_active_member()));
create policy attendances_select on public.attendances
  for select to authenticated using ((select public.is_active_member()));

-- ---------------------------------------------------------------- helper interni (non esposti)
create function private.lock_active_caller(out caller_id uuid, out caller_is_admin boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  select p.id, p.app_role = 'admin'
  into caller_id, caller_is_admin
  from public.profiles p
  where p.id = auth.uid() and p.status = 'active'
  for share;

  if not found then
    raise exception 'Accesso riservato ai membri attivi' using errcode = '42501';
  end if;
end;
$$;

create function private.lock_match(p_match_id uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
  return m;
end;
$$;

create function private.lock_managed_match(p_match_id uuid)
returns public.matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
begin
  c := private.lock_active_caller();
  m := private.lock_match(p_match_id);
  if m.created_by is distinct from c.caller_id and not c.caller_is_admin then
    raise exception 'Solo l''organizzatore o un admin può gestire questa partita' using errcode = '42501';
  end if;
  if m.status = 'cancelled' then
    raise exception 'La partita è annullata' using errcode = '22023';
  end if;
  return m;
end;
$$;

create function private.confirmed_count(p_match_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.attendances where match_id = p_match_id and status = 'confirmed';
$$;

create function private.check_match_fields(
  p_venue_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_rsvp_deadline timestamptz
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.venues where id = p_venue_id) then
    raise exception 'Campo non trovato' using errcode = 'P0002';
  end if;
  if p_starts_at <= now() then
    raise exception 'La partita deve iniziare nel futuro' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at then
    raise exception 'La fine deve essere dopo l''inizio' using errcode = '22023';
  end if;
  if p_rsvp_deadline > p_starts_at then
    raise exception 'La scadenza conferme deve essere prima dell''inizio' using errcode = '22023';
  end if;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- profilo
create function public.update_my_profile(
  p_full_name text,
  p_nickname text,
  p_preferred_role public.player_role,
  p_secondary_roles public.player_role[],
  p_foot public.preferred_foot
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_nick text := nullif(btrim(coalesce(p_nickname, '')), '');
begin
  c := private.lock_active_caller();

  if char_length(v_name) not between 2 and 100 then
    raise exception 'Il nome deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if v_nick is not null and char_length(v_nick) > 30 then
    raise exception 'Il nickname può avere al massimo 30 caratteri' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = v_name,
      nickname = v_nick,
      preferred_role = p_preferred_role,
      secondary_roles = coalesce((
        select array_agg(distinct r order by r)
        from unnest(coalesce(p_secondary_roles, '{}')) as r
        where r is distinct from p_preferred_role
      ), '{}'),
      foot = p_foot
  where id = c.caller_id;
end;
$$;

-- ---------------------------------------------------------------- campi
create function public.create_venue(p_name text, p_address text, p_maps_url text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_id uuid;
begin
  c := private.lock_active_caller();

  if exists (select 1 from public.venues where lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'Esiste già un campo con questo nome' using errcode = '23505';
  end if;

  insert into public.venues (name, address, maps_url, created_by)
  values (btrim(p_name), nullif(btrim(coalesce(p_address, '')), ''), nullif(btrim(coalesce(p_maps_url, '')), ''), c.caller_id)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.update_venue(p_venue_id uuid, p_name text, p_address text, p_maps_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_owner uuid;
begin
  c := private.lock_active_caller();

  select created_by into v_owner from public.venues where id = p_venue_id for update;
  if not found then
    raise exception 'Campo non trovato' using errcode = 'P0002';
  end if;
  if v_owner is distinct from c.caller_id and not c.caller_is_admin then
    raise exception 'Solo chi ha creato il campo o un admin può modificarlo' using errcode = '42501';
  end if;
  if exists (select 1 from public.venues where id <> p_venue_id and lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'Esiste già un campo con questo nome' using errcode = '23505';
  end if;

  update public.venues
  set name = btrim(p_name),
      address = nullif(btrim(coalesce(p_address, '')), ''),
      maps_url = nullif(btrim(coalesce(p_maps_url, '')), '')
  where id = p_venue_id;
end;
$$;

-- ---------------------------------------------------------------- partite
create function public.create_match(
  p_venue_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_rsvp_deadline timestamptz,
  p_players_per_team integer,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_id uuid;
begin
  c := private.lock_active_caller();
  perform private.check_match_fields(p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline);

  insert into public.matches (venue_id, starts_at, ends_at, rsvp_deadline, players_per_team, notes, created_by)
  values (p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline, p_players_per_team,
          nullif(btrim(coalesce(p_notes, '')), ''), c.caller_id)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.update_match(
  p_match_id uuid,
  p_venue_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_rsvp_deadline timestamptz,
  p_players_per_team integer,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_confirmed integer;
begin
  m := private.lock_managed_match(p_match_id);
  perform private.check_match_fields(p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline);

  v_confirmed := private.confirmed_count(p_match_id);
  if v_confirmed > 2 * p_players_per_team then
    raise exception 'Ci sono % confermati: sposta qualcuno in lista d''attesa prima di ridurre la modalità', v_confirmed
      using errcode = '22023';
  end if;

  update public.matches
  set venue_id = p_venue_id,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      rsvp_deadline = p_rsvp_deadline,
      players_per_team = p_players_per_team,
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      updated_at = now()
  where id = p_match_id;
end;
$$;

create function public.cancel_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_managed_match(p_match_id);
  update public.matches set status = 'cancelled', updated_at = now() where id = p_match_id;
end;
$$;

-- Cambio modalità rapido: tocca solo players_per_team, sulla riga attuale bloccata.
create function public.set_match_players_per_team(p_match_id uuid, p_players_per_team integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_confirmed integer;
begin
  perform private.lock_managed_match(p_match_id);

  if p_players_per_team is null or p_players_per_team not between 2 and 11 then
    raise exception 'Modalità non valida' using errcode = '22023';
  end if;
  v_confirmed := private.confirmed_count(p_match_id);
  if v_confirmed > 2 * p_players_per_team then
    raise exception 'Ci sono % confermati: sposta qualcuno in lista d''attesa prima di ridurre la modalità', v_confirmed
      using errcode = '22023';
  end if;

  update public.matches set players_per_team = p_players_per_team, updated_at = now() where id = p_match_id;
end;
$$;

-- ---------------------------------------------------------------- presenze (giocatore)
-- 'yes': confermato solo se c'è posto E la lista d'attesa è vuota (nessuno scavalca la coda),
--        altrimenti in coda. Ripetere 'yes' non cambia posizione. Solo prima della scadenza.
-- 'maybe': non occupa posto. Solo prima della scadenza.
-- 'no': fino all'inizio della partita. Nessuna promozione automatica.
create function public.set_attendance(p_match_id uuid, p_response text)
returns public.attendance_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
  v_current public.attendance_status;
  v_new public.attendance_status;
  v_pos bigint;
begin
  if p_response is null or p_response not in ('yes', 'maybe', 'no') then
    raise exception 'Risposta non valida' using errcode = '22023';
  end if;

  c := private.lock_active_caller();
  m := private.lock_match(p_match_id);

  if m.status = 'cancelled' then
    raise exception 'La partita è annullata' using errcode = '22023';
  end if;

  select status into v_current from public.attendances
  where match_id = p_match_id and player_id = c.caller_id;

  if p_response = 'no' then
    if now() >= m.starts_at then
      raise exception 'La partita è già iniziata' using errcode = '22023';
    end if;
    v_new := 'declined';
  else
    if now() >= m.rsvp_deadline then
      raise exception 'La scadenza per le conferme è passata: contatta l''organizzatore' using errcode = '22023';
    end if;

    if p_response = 'maybe' then
      v_new := 'maybe';
    elsif v_current in ('confirmed', 'waitlist') then
      return v_current;
    elsif private.confirmed_count(p_match_id) < 2 * m.players_per_team
      and not exists (select 1 from public.attendances where match_id = p_match_id and status = 'waitlist') then
      v_new := 'confirmed';
    else
      v_new := 'waitlist';
      v_pos := nextval('public.waitlist_seq');
    end if;
  end if;

  insert into public.attendances (match_id, player_id, status, waitlist_pos, updated_at)
  values (p_match_id, c.caller_id, v_new, v_pos, now())
  on conflict (match_id, player_id)
  do update set status = excluded.status, waitlist_pos = excluded.waitlist_pos, updated_at = now();

  return v_new;
end;
$$;

-- ---------------------------------------------------------------- presenze (organizzatore / admin)
-- 'promote': da lista d'attesa a confermato, se c'è posto.
-- 'demote' : da confermato a lista d'attesa, in TESTA alla coda.
-- 'remove' : diventa "Non partecipo" (può rispondere di nuovo, va in coda).
create function public.organizer_set_attendance(p_match_id uuid, p_player_id uuid, p_action text)
returns public.attendance_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_current public.attendance_status;
  v_new public.attendance_status;
  v_pos bigint;
begin
  if p_action is null or p_action not in ('promote', 'demote', 'remove') then
    raise exception 'Azione non valida' using errcode = '22023';
  end if;

  m := private.lock_managed_match(p_match_id);

  select status into v_current from public.attendances
  where match_id = p_match_id and player_id = p_player_id
  for update;
  if not found then
    raise exception 'Il giocatore non ha risposto a questa partita' using errcode = 'P0002';
  end if;

  if p_action = 'promote' then
    if v_current <> 'waitlist' then
      raise exception 'Il giocatore non è in lista d''attesa' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles where id = p_player_id and status = 'active') then
      raise exception 'Il giocatore non è un membro attivo' using errcode = '22023';
    end if;
    if private.confirmed_count(p_match_id) >= 2 * m.players_per_team then
      raise exception 'Partita piena: libera un posto o passa a una modalità più grande' using errcode = '22023';
    end if;
    v_new := 'confirmed';
  elsif p_action = 'demote' then
    if v_current <> 'confirmed' then
      raise exception 'Il giocatore non è tra i confermati' using errcode = '22023';
    end if;
    v_new := 'waitlist';
    select coalesce(min(waitlist_pos) - 1, nextval('public.waitlist_seq')) into v_pos
    from public.attendances where match_id = p_match_id and status = 'waitlist';
  else
    if v_current = 'declined' then
      raise exception 'Il giocatore non partecipa già' using errcode = '22023';
    end if;
    v_new := 'declined';
  end if;

  update public.attendances
  set status = v_new, waitlist_pos = v_pos, updated_at = now()
  where match_id = p_match_id and player_id = p_player_id;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------- disattivazione: libera i posti futuri
create or replace function public.admin_set_member_status(target uuid, new_status public.member_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  if target = auth.uid() then
    raise exception 'Non puoi cambiare il tuo stato' using errcode = '42501';
  end if;

  select app_role into v_role from public.profiles where id = target for update;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
  if v_role = 'admin' then
    raise exception 'Non puoi cambiare lo stato di un admin' using errcode = '42501';
  end if;

  update public.profiles
  set status      = new_status,
      approved_at = case when new_status = 'active' then now() else approved_at end,
      approved_by = case when new_status = 'active' then auth.uid() else approved_by end
  where id = target;

  -- Nessuna promozione automatica; alla riattivazione le presenze non vengono ripristinate.
  if new_status in ('disabled', 'rejected') then
    update public.attendances a
    set status = 'declined', waitlist_pos = null, updated_at = now()
    from public.matches m
    where a.match_id = m.id
      and a.player_id = target
      and a.status <> 'declined'
      and m.status = 'scheduled'
      and m.starts_at > now();
  end if;
end;
$$;

-- ---------------------------------------------------------------- permessi RPC
revoke execute on function public.update_my_profile(text, text, public.player_role, public.player_role[], public.preferred_foot) from public, anon;
revoke execute on function public.create_venue(text, text, text) from public, anon;
revoke execute on function public.update_venue(uuid, text, text, text) from public, anon;
revoke execute on function public.create_match(uuid, timestamptz, timestamptz, timestamptz, integer, text) from public, anon;
revoke execute on function public.update_match(uuid, uuid, timestamptz, timestamptz, timestamptz, integer, text) from public, anon;
revoke execute on function public.cancel_match(uuid) from public, anon;
revoke execute on function public.set_match_players_per_team(uuid, integer) from public, anon;
revoke execute on function public.set_attendance(uuid, text) from public, anon;
revoke execute on function public.organizer_set_attendance(uuid, uuid, text) from public, anon;

grant execute on function public.update_my_profile(text, text, public.player_role, public.player_role[], public.preferred_foot) to authenticated;
grant execute on function public.create_venue(text, text, text) to authenticated;
grant execute on function public.update_venue(uuid, text, text, text) to authenticated;
grant execute on function public.create_match(uuid, timestamptz, timestamptz, timestamptz, integer, text) to authenticated;
grant execute on function public.update_match(uuid, uuid, timestamptz, timestamptz, timestamptz, integer, text) to authenticated;
grant execute on function public.cancel_match(uuid) to authenticated;
grant execute on function public.set_match_players_per_team(uuid, integer) to authenticated;
grant execute on function public.set_attendance(uuid, text) to authenticated;
grant execute on function public.organizer_set_attendance(uuid, uuid, text) to authenticated;
