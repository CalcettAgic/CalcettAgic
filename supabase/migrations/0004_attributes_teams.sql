-- AGIC FOOTBALL CLUB - Step 2: caratteristiche giocatori, squadre e moduli.
-- Caratteristiche: le modificano solo gli admin (RPC), visibili a tutti i membri attivi.
-- Squadre: le salvano organizzatore e admin (RPC). Il portiere è a turno: lo slot 0 è la porta.

-- ---------------------------------------------------------------- caratteristiche
create table public.player_attributes (
  player_id      uuid primary key references public.profiles (id) on delete cascade,
  pace           numeric(4, 1) not null check (pace between 1 and 99),
  shooting       numeric(4, 1) not null check (shooting between 1 and 99),
  passing        numeric(4, 1) not null check (passing between 1 and 99),
  dribbling      numeric(4, 1) not null check (dribbling between 1 and 99),
  defending      numeric(4, 1) not null check (defending between 1 and 99),
  physical       numeric(4, 1) not null check (physical between 1 and 99),
  stamina        numeric(4, 1) not null check (stamina between 1 and 99),
  vision         numeric(4, 1) not null check (vision between 1 and 99),
  gk_reflexes    numeric(4, 1) not null check (gk_reflexes between 1 and 99),
  gk_positioning numeric(4, 1) not null check (gk_positioning between 1 and 99),
  gk_handling    numeric(4, 1) not null check (gk_handling between 1 and 99),
  gk_diving      numeric(4, 1) not null check (gk_diving between 1 and 99),
  gk_kicking     numeric(4, 1) not null check (gk_kicking between 1 and 99),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id) on delete set null
);

create table public.attribute_history (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references public.profiles (id) on delete cascade,
  attributes jsonb not null,
  reason     text not null default 'admin',
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index attribute_history_player_idx on public.attribute_history (player_id, changed_at);

-- ---------------------------------------------------------------- squadre
alter table public.matches
  add column formation_a text,
  add column formation_b text,
  add column teams_updated_at timestamptz;

create table public.match_teams (
  match_id  uuid not null references public.matches (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  team      text not null check (team in ('A', 'B')),
  slot      smallint not null check (slot between 0 and 10),
  primary key (match_id, player_id),
  unique (match_id, team, slot)
);

-- ---------------------------------------------------------------- RLS: sola lettura per membri attivi
alter table public.player_attributes enable row level security;
alter table public.attribute_history enable row level security;
alter table public.match_teams enable row level security;

revoke all on public.player_attributes, public.attribute_history, public.match_teams from anon, authenticated;
grant select on public.player_attributes, public.attribute_history, public.match_teams to authenticated;

create policy player_attributes_select on public.player_attributes
  for select to authenticated using ((select public.is_active_member()));
create policy attribute_history_select on public.attribute_history
  for select to authenticated using ((select public.is_active_member()));
create policy match_teams_select on public.match_teams
  for select to authenticated using ((select public.is_active_member()));

-- ---------------------------------------------------------------- RPC: caratteristiche (solo admin)
create function public.admin_set_attributes(p_player_id uuid, p_attributes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  k text;
  v numeric;
  v_attrs jsonb := '{}';
  v_keys constant text[] := array[
    'pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision',
    'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'];
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_player_id and status = 'active') then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;
  if p_attributes is null or jsonb_typeof(p_attributes) <> 'object' then
    raise exception 'Caratteristiche non valide' using errcode = '22023';
  end if;

  foreach k in array v_keys loop
    if jsonb_typeof(p_attributes -> k) is distinct from 'number' then
      raise exception 'Manca il valore di %', k using errcode = '22023';
    end if;
    v := round((p_attributes ->> k)::numeric, 1);
    if v < 1 or v > 99 then
      raise exception 'I valori devono essere tra 1 e 99 (%)', k using errcode = '22023';
    end if;
    v_attrs := v_attrs || jsonb_build_object(k, v);
  end loop;

  insert into public.player_attributes as pa (
    player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
    gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking, updated_at, updated_by)
  values (
    p_player_id,
    (v_attrs ->> 'pace')::numeric, (v_attrs ->> 'shooting')::numeric, (v_attrs ->> 'passing')::numeric,
    (v_attrs ->> 'dribbling')::numeric, (v_attrs ->> 'defending')::numeric, (v_attrs ->> 'physical')::numeric,
    (v_attrs ->> 'stamina')::numeric, (v_attrs ->> 'vision')::numeric,
    (v_attrs ->> 'gk_reflexes')::numeric, (v_attrs ->> 'gk_positioning')::numeric, (v_attrs ->> 'gk_handling')::numeric,
    (v_attrs ->> 'gk_diving')::numeric, (v_attrs ->> 'gk_kicking')::numeric,
    now(), c.caller_id)
  on conflict (player_id) do update set
    pace = excluded.pace, shooting = excluded.shooting, passing = excluded.passing,
    dribbling = excluded.dribbling, defending = excluded.defending, physical = excluded.physical,
    stamina = excluded.stamina, vision = excluded.vision,
    gk_reflexes = excluded.gk_reflexes, gk_positioning = excluded.gk_positioning, gk_handling = excluded.gk_handling,
    gk_diving = excluded.gk_diving, gk_kicking = excluded.gk_kicking,
    updated_at = now(), updated_by = c.caller_id;

  insert into public.attribute_history (player_id, attributes, reason, changed_by)
  values (p_player_id, v_attrs, 'admin', c.caller_id);
end;
$$;

-- ---------------------------------------------------------------- RPC: squadre (organizzatore / admin)
-- p_assignments: [{"player_id": "...", "team": "A"|"B", "slot": 0..n-1}], slot 0 = porta (a turno).
-- Tutti i confermati vanno assegnati; squadre di dimensione uguale o con 1 di differenza;
-- il modulo deve avere (giocatori della squadra - 1) giocatori di movimento.
create function private.formation_outfield(p_formation text)
returns integer
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_total integer := 0;
  v_part text;
begin
  if p_formation is null or p_formation !~ '^[1-9](-[1-9]){0,3}$' then
    raise exception 'Modulo non valido: %', coalesce(p_formation, '(vuoto)') using errcode = '22023';
  end if;
  foreach v_part in array string_to_array(p_formation, '-') loop
    v_total := v_total + v_part::integer;
  end loop;
  return v_total;
end;
$$;

revoke all on function private.formation_outfield(text) from public, anon, authenticated;

create function public.save_teams(p_match_id uuid, p_formation_a text, p_formation_b text, p_assignments jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_size_a integer;
  v_size_b integer;
  v_rows integer;
begin
  perform private.lock_managed_match(p_match_id);

  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'Squadre non valide' using errcode = '22023';
  end if;


  select count(*) into v_rows from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint);
  if exists (select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint) where player_id is null or team is null or team not in ('A', 'B') or slot is null) then
    raise exception 'Ogni giocatore deve avere squadra e posizione' using errcode = '22023';
  end if;
  if (select count(distinct player_id) from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint)) <> v_rows then
    raise exception 'Un giocatore compare più volte' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint)
    where not exists (select 1 from public.attendances a
                      where a.match_id = p_match_id and a.player_id = t.player_id and a.status = 'confirmed')
  ) then
    raise exception 'Nelle squadre ci sono giocatori non confermati' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.attendances a
    where a.match_id = p_match_id and a.status = 'confirmed'
      and not exists (select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint) where t.player_id = a.player_id)
  ) then
    raise exception 'Tutti i confermati devono essere in una squadra' using errcode = '22023';
  end if;

  select count(*) filter (where team = 'A'), count(*) filter (where team = 'B') into v_size_a, v_size_b from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint);
  if v_size_a < 2 or v_size_b < 2 or abs(v_size_a - v_size_b) > 1 then
    raise exception 'Le squadre devono avere almeno 2 giocatori e al massimo 1 di differenza' using errcode = '22023';
  end if;
  if private.formation_outfield(p_formation_a) <> v_size_a - 1 or private.formation_outfield(p_formation_b) <> v_size_b - 1 then
    raise exception 'Il modulo non corrisponde al numero di giocatori' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint) where slot >= case team when 'A' then v_size_a else v_size_b end)
     or exists (select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint) group by team, slot having count(*) > 1) then
    raise exception 'Posizioni non valide' using errcode = '22023';
  end if;

  delete from public.match_teams where match_id = p_match_id;
  insert into public.match_teams (match_id, player_id, team, slot)
  select p_match_id, player_id, team, slot from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint);

  update public.matches
  set formation_a = p_formation_a, formation_b = p_formation_b, teams_updated_at = now(), updated_at = now()
  where id = p_match_id;
end;
$$;

-- Chi non è più confermato esce dalla squadra (l'organizzatore poi ricompone).
create function private.remove_unconfirmed_from_teams()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'confirmed' and new.status <> 'confirmed' then
    delete from public.match_teams where match_id = new.match_id and player_id = new.player_id;
  end if;
  return new;
end;
$$;

revoke all on function private.remove_unconfirmed_from_teams() from public, anon, authenticated;

create trigger attendances_leave_team
  after update of status on public.attendances
  for each row execute function private.remove_unconfirmed_from_teams();

-- ---------------------------------------------------------------- disattivazione: stesso lock delle partite
-- Blocca le partite future coinvolte prima di modificare le presenze, così non si incrocia con save_teams.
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

  if new_status in ('disabled', 'rejected') then
    perform 1
    from public.matches m
    where m.status = 'scheduled'
      and m.starts_at > now()
      and exists (select 1 from public.attendances a
                  where a.match_id = m.id and a.player_id = target and a.status <> 'declined')
    order by m.id
    for update;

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
revoke execute on function public.admin_set_attributes(uuid, jsonb) from public, anon;
revoke execute on function public.save_teams(uuid, text, text, jsonb) from public, anon;
grant execute on function public.admin_set_attributes(uuid, jsonb) to authenticated;
grant execute on function public.save_teams(uuid, text, text, jsonb) to authenticated;
