-- AGIC FOOTBALL CLUB - Step 2.5: nickname unico, stelle skill / piede debole, turni in porta.

-- ---------------------------------------------------------------- nickname unico (maiuscole/minuscole ignorate)
-- Se esistono già duplicati, il nickname resta a chi l'ha impostato per primo (profilo più vecchio);
-- gli altri lo perdono e potranno sceglierne uno nuovo.
update public.profiles p
set nickname = null
where p.nickname is not null
  and exists (
    select 1 from public.profiles o
    where o.nickname is not null
      and lower(btrim(o.nickname)) = lower(btrim(p.nickname))
      and (o.created_at, o.id) < (p.created_at, p.id)
  );

create unique index profiles_nickname_key on public.profiles (lower(btrim(nickname))) where nickname is not null;

create or replace function public.update_my_profile(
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
  if v_nick is not null and exists (
    select 1 from public.profiles where id <> c.caller_id and lower(btrim(nickname)) = lower(v_nick)
  ) then
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end if;

  begin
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
  exception when unique_violation then
    -- Due salvataggi contemporanei con lo stesso nickname.
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end;
end;
$$;

-- ---------------------------------------------------------------- stelle skill e piede debole (1-5)
alter table public.player_attributes
  add column skill_moves smallint not null default 3 check (skill_moves between 1 and 5),
  add column weak_foot smallint not null default 3 check (weak_foot between 1 and 5);

create or replace function public.admin_set_attributes(p_player_id uuid, p_attributes jsonb)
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
  v_stars constant text[] := array['skill_moves', 'weak_foot'];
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

  foreach k in array v_stars loop
    if jsonb_typeof(p_attributes -> k) is distinct from 'number' then
      raise exception 'Manca il valore di %', k using errcode = '22023';
    end if;
    v := (p_attributes ->> k)::numeric;
    if v <> trunc(v) or v < 1 or v > 5 then
      raise exception 'Le stelle devono essere un numero intero tra 1 e 5 (%)', k using errcode = '22023';
    end if;
    v_attrs := v_attrs || jsonb_build_object(k, v::integer);
  end loop;

  insert into public.player_attributes (
    player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
    gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking, skill_moves, weak_foot, updated_at, updated_by)
  values (
    p_player_id,
    (v_attrs ->> 'pace')::numeric, (v_attrs ->> 'shooting')::numeric, (v_attrs ->> 'passing')::numeric,
    (v_attrs ->> 'dribbling')::numeric, (v_attrs ->> 'defending')::numeric, (v_attrs ->> 'physical')::numeric,
    (v_attrs ->> 'stamina')::numeric, (v_attrs ->> 'vision')::numeric,
    (v_attrs ->> 'gk_reflexes')::numeric, (v_attrs ->> 'gk_positioning')::numeric, (v_attrs ->> 'gk_handling')::numeric,
    (v_attrs ->> 'gk_diving')::numeric, (v_attrs ->> 'gk_kicking')::numeric,
    (v_attrs ->> 'skill_moves')::smallint, (v_attrs ->> 'weak_foot')::smallint,
    now(), c.caller_id)
  on conflict (player_id) do update set
    pace = excluded.pace, shooting = excluded.shooting, passing = excluded.passing,
    dribbling = excluded.dribbling, defending = excluded.defending, physical = excluded.physical,
    stamina = excluded.stamina, vision = excluded.vision,
    gk_reflexes = excluded.gk_reflexes, gk_positioning = excluded.gk_positioning, gk_handling = excluded.gk_handling,
    gk_diving = excluded.gk_diving, gk_kicking = excluded.gk_kicking,
    skill_moves = excluded.skill_moves, weak_foot = excluded.weak_foot,
    updated_at = now(), updated_by = c.caller_id;

  insert into public.attribute_history (player_id, attributes, reason, changed_by)
  values (p_player_id, v_attrs, 'admin', c.caller_id);
end;
$$;

-- ---------------------------------------------------------------- turni in porta
-- gk_order: ordine del turno in porta dentro la squadra (1 = inizia in porta).
alter table public.match_teams add column gk_order smallint check (gk_order between 1 and 11);
update public.match_teams t
set gk_order = t.slot + 1
where gk_order is null;
alter table public.match_teams alter column gk_order set not null;
alter table public.match_teams add constraint match_teams_gk_order_key unique (match_id, team, gk_order);

-- p_assignments: [{"player_id", "team": "A"|"B", "slot": 0..n-1, "gk_order": 1..n}]
create or replace function public.save_teams(p_match_id uuid, p_formation_a text, p_formation_b text, p_assignments jsonb)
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

  select count(*) into v_rows
  from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint);
  if exists (
    select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
    where player_id is null or team is null or team not in ('A', 'B') or slot is null or gk_order is null
  ) then
    raise exception 'Ogni giocatore deve avere squadra, posizione e turno in porta' using errcode = '22023';
  end if;
  if (select count(distinct player_id)
      from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)) <> v_rows then
    raise exception 'Un giocatore compare più volte' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
    where not exists (select 1 from public.attendances a
                      where a.match_id = p_match_id and a.player_id = t.player_id and a.status = 'confirmed')
  ) then
    raise exception 'Nelle squadre ci sono giocatori non confermati' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.attendances a
    where a.match_id = p_match_id and a.status = 'confirmed'
      and not exists (select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
                      where t.player_id = a.player_id)
  ) then
    raise exception 'Tutti i confermati devono essere in una squadra' using errcode = '22023';
  end if;

  select count(*) filter (where team = 'A'), count(*) filter (where team = 'B') into v_size_a, v_size_b
  from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint);
  if v_size_a < 2 or v_size_b < 2 or abs(v_size_a - v_size_b) > 1 then
    raise exception 'Le squadre devono avere almeno 2 giocatori e al massimo 1 di differenza' using errcode = '22023';
  end if;
  if private.formation_outfield(p_formation_a) <> v_size_a - 1 or private.formation_outfield(p_formation_b) <> v_size_b - 1 then
    raise exception 'Il modulo non corrisponde al numero di giocatori' using errcode = '22023';
  end if;
  if exists (
       select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
       where slot >= case team when 'A' then v_size_a else v_size_b end)
     or exists (
       select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
       group by team, slot having count(*) > 1) then
    raise exception 'Posizioni non valide' using errcode = '22023';
  end if;
  if exists (
       select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
       where gk_order < 1 or gk_order > case team when 'A' then v_size_a else v_size_b end)
     or exists (
       select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
       group by team, gk_order having count(*) > 1)
     or exists (
       -- Il primo turno in porta è sempre di chi occupa il posto "porta" (slot 0).
       select 1 from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint)
       where (slot = 0) <> (gk_order = 1)) then
    raise exception 'Turni in porta non validi' using errcode = '22023';
  end if;

  delete from public.match_teams where match_id = p_match_id;
  insert into public.match_teams (match_id, player_id, team, slot, gk_order)
  select p_match_id, player_id, team, slot, gk_order
  from jsonb_to_recordset(p_assignments) as t(player_id uuid, team text, slot smallint, gk_order smallint);

  update public.matches
  set formation_a = p_formation_a, formation_b = p_formation_b, teams_updated_at = now(), updated_at = now()
  where id = p_match_id;
end;
$$;
