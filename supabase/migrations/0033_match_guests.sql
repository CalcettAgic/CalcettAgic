-- CalcettAgic - Step 5.17: esterni (ospiti) a una partita.
-- Un esterno e' una persona senza account, inserita a mano dall'organizzatore (o da un admin) per una sola partita: nome e cognome,
-- eventuali ruoli e una bravura da 1 a 10 (serve solo a bilanciare le squadre). Gioca, segna e puo' essere votato MVP, ma:
--   * non entra in classifiche, medie voto, caratteristiche, Overall, schede o elenchi dei giocatori;
--   * non vota e non riceve voti singoli;
--   * non occupa nulla dopo la partita: il profilo resta solo come nome nello storico di quella partita.
-- Tecnicamente e' una riga di profiles (cosi' presenze, squadre, tabellino e MVP funzionano senza cambiare nulla) con is_guest = true,
-- stato 'disabled' (quindi invisibile a tutto cio' che guarda i membri attivi) e nessun legame con auth.users.

-- ---------------------------------------------------------------- profili senza account
alter table public.profiles drop constraint profiles_id_fkey;

alter table public.profiles
  add column is_guest boolean not null default false,
  add column guest_match_id uuid references public.matches (id) on delete cascade,
  add column guest_skill smallint check (guest_skill between 1 and 10),
  add constraint profiles_guest_check check (
    is_guest = (guest_match_id is not null)
    and is_guest = (guest_skill is not null)
    and (not is_guest or (status = 'disabled' and app_role = 'user'))
  );

-- Senza la chiave verso auth.users, se un account viene cancellato il suo profilo va tolto a mano.
create function private.delete_profile_of_deleted_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.profiles where id = old.id and not is_guest;
  return old;
end;
$$;

revoke all on function private.delete_profile_of_deleted_user() from public, anon, authenticated;

create trigger on_auth_user_deleted
  after delete on auth.users
  for each row execute function private.delete_profile_of_deleted_user();

-- I colleghi attivi leggono anche gli esterni (solo nome, ruoli e bravura: non hanno email ne' altri dati).
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (status = 'active' and (select public.is_active_member()))
    or (is_guest and (select public.is_active_member()))
    or (select public.is_admin())
  );

-- ---------------------------------------------------------------- aggiungere, modificare, togliere
create function public.add_match_guest(
  p_match_id uuid, p_name text, p_role public.player_role, p_secondary_roles public.player_role[], p_skill integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  m := private.lock_managed_match(p_match_id);

  if char_length(v_name) not between 2 and 100 then
    raise exception 'Il nome deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if p_skill is null or p_skill not between 1 and 10 then
    raise exception 'La bravura va da 1 a 10' using errcode = '22023';
  end if;
  if (select count(*) from public.profiles where guest_match_id = p_match_id) >= 8 then
    raise exception 'Troppi esterni per questa partita (massimo 8)' using errcode = '22023';
  end if;
  if private.confirmed_count(p_match_id) >= 2 * m.players_per_team then
    raise exception 'Partita piena: libera un posto o passa a una modalità più grande' using errcode = '22023';
  end if;

  v_id := gen_random_uuid();
  insert into public.profiles (id, full_name, status, app_role, preferred_role, secondary_roles, is_guest, guest_match_id, guest_skill)
  values (
    v_id, v_name, 'disabled', 'user', p_role,
    coalesce((
      select array_agg(distinct r order by r)
      from unnest(coalesce(p_secondary_roles, '{}')) as r
      where r is distinct from p_role
    ), '{}'),
    true, p_match_id, p_skill);
  insert into public.attendances (match_id, player_id, status, waitlist_pos, updated_at)
  values (p_match_id, v_id, 'confirmed', null, now());
  return v_id;
end;
$$;

create function public.update_match_guest(
  p_guest_id uuid, p_name text, p_role public.player_role, p_secondary_roles public.player_role[], p_skill integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_match uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select guest_match_id into v_match from public.profiles where id = p_guest_id and is_guest;
  if not found then
    raise exception 'Esterno non trovato' using errcode = 'P0002';
  end if;
  m := private.lock_managed_match(v_match);

  if char_length(v_name) not between 2 and 100 then
    raise exception 'Il nome deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if p_skill is null or p_skill not between 1 and 10 then
    raise exception 'La bravura va da 1 a 10' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = v_name,
      preferred_role = p_role,
      secondary_roles = coalesce((
        select array_agg(distinct r order by r)
        from unnest(coalesce(p_secondary_roles, '{}')) as r
        where r is distinct from p_role
      ), '{}'),
      guest_skill = p_skill
  where id = p_guest_id and is_guest;
end;
$$;

-- Si toglie solo prima del risultato (dopo, lock_managed_match blocca ogni modifica): l'esterno resta nello storico.
create function public.remove_match_guest(p_guest_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match uuid;
begin
  select guest_match_id into v_match from public.profiles where id = p_guest_id and is_guest;
  if not found then
    raise exception 'Esterno non trovato' using errcode = 'P0002';
  end if;
  perform private.lock_managed_match(v_match);
  delete from public.profiles where id = p_guest_id and is_guest;
end;
$$;

revoke execute on function public.add_match_guest(uuid, text, public.player_role, public.player_role[], integer) from public, anon;
revoke execute on function public.update_match_guest(uuid, text, public.player_role, public.player_role[], integer) from public, anon;
revoke execute on function public.remove_match_guest(uuid) from public, anon;
grant execute on function public.add_match_guest(uuid, text, public.player_role, public.player_role[], integer) to authenticated;
grant execute on function public.update_match_guest(uuid, text, public.player_role, public.player_role[], integer) to authenticated;
grant execute on function public.remove_match_guest(uuid) to authenticated;

-- Le presenze di un esterno non si cambiano con le azioni dei giocatori (promuovi, in attesa, rimuovi): si usa "Togli".
create function private.guard_guest_attendance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where id = new.player_id and is_guest) then
    raise exception 'Un esterno si toglie dalla partita con "Togli", non cambiando la presenza' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_guest_attendance() from public, anon, authenticated;

create trigger attendances_guard_guest
  before update on public.attendances
  for each row execute function private.guard_guest_attendance();

-- ---------------------------------------------------------------- niente caratteristiche per gli esterni
-- ensure_default_attributes e' la versione della 0021: chi viene messo in squadra riceve la valutazione 50, tranne gli esterni
-- (senza caratteristiche non hanno Overall, scheda ne' crescita a fine partita).
create or replace function private.ensure_default_attributes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb;
begin
  if exists (select 1 from public.profiles where id = new.player_id and is_guest) then
    return new;
  end if;

  insert into public.player_attributes as pa (
    player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
    gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking)
  values (new.player_id, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50)
  on conflict (player_id) do nothing
  returning to_jsonb(pa.*) - 'player_id' - 'updated_at' - 'updated_by' into v_new;

  if v_new is not null then
    insert into public.attribute_history (player_id, attributes, reason, changed_by)
    values (new.player_id, v_new, 'baseline', null);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- voti: gli esterni non si votano (ma possono essere MVP)
-- submit_ratings e' la versione della 0023: cambia solo chi si vota (e quanti voti servono per chiudere), mai l'MVP.
create or replace function public.submit_ratings(
  p_match_id uuid, p_ratings jsonb, p_mvp uuid, p_intensity integer, p_fun integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
  v_roster integer;
begin
  c := private.lock_active_caller();
  m := private.lock_match(p_match_id);

  if m.result_at is null or m.finalized_at is not null or now() >= m.ratings_close_at then
    raise exception 'Le votazioni non sono aperte' using errcode = '22023';
  end if;
  if not exists (select 1 from public.match_teams where match_id = p_match_id and player_id = c.caller_id) then
    raise exception 'Può votare solo chi ha giocato la partita' using errcode = '42501';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'array' then
    raise exception 'Voti non validi' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_ratings) as r(player_id uuid, overall integer, technique integer, tactics integer,
                                            effort integer, fair_play integer, performance integer)
    where r.player_id is null or r.player_id = c.caller_id
       or not exists (select 1 from public.match_teams t join public.profiles p on p.id = t.player_id
                      where t.match_id = p_match_id and t.player_id = r.player_id and not p.is_guest)
       or r.overall is null or r.overall not between 1 and 10
       or coalesce(least(r.technique, r.tactics, r.effort, r.fair_play, r.performance), 1) < 1
       or coalesce(greatest(r.technique, r.tactics, r.effort, r.fair_play, r.performance), 10) > 10
  ) then
    raise exception 'Voti non validi: solo altri giocatori della partita, valori da 1 a 10' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_ratings))
     <> (select count(distinct e ->> 'player_id') from jsonb_array_elements(p_ratings) as e) then
    raise exception 'Un giocatore compare più volte' using errcode = '22023';
  end if;
  -- Il voto generale è obbligatorio per tutti gli altri giocatori della partita (gli esterni non si votano).
  if (select count(*) from jsonb_array_elements(p_ratings))
     <> (select count(*) from public.match_teams t join public.profiles p on p.id = t.player_id
         where t.match_id = p_match_id and t.player_id <> c.caller_id and not p.is_guest) then
    raise exception 'Dai il voto generale a tutti gli altri giocatori della partita' using errcode = '22023';
  end if;

  if p_mvp is not null and (p_mvp = c.caller_id
      or not exists (select 1 from public.match_teams where match_id = p_match_id and player_id = p_mvp)) then
    raise exception 'MVP non valido: scegli un altro giocatore della partita' using errcode = '22023';
  end if;
  if (p_intensity is not null and p_intensity not between 1 and 5) or (p_fun is not null and p_fun not between 1 and 5) then
    raise exception 'Intensità e divertimento vanno da 1 a 5' using errcode = '22023';
  end if;

  insert into public.ratings (match_id, rater_id, ratee_id, overall, technique, tactics, effort, fair_play, performance)
  select p_match_id, c.caller_id, r.player_id, r.overall, r.technique, r.tactics, r.effort, r.fair_play, r.performance
  from jsonb_to_recordset(p_ratings) as r(player_id uuid, overall integer, technique integer, tactics integer,
                                          effort integer, fair_play integer, performance integer)
  on conflict (match_id, rater_id, ratee_id) do update set
    overall = excluded.overall, technique = excluded.technique, tactics = excluded.tactics,
    effort = excluded.effort, fair_play = excluded.fair_play, performance = excluded.performance,
    updated_at = now();

  if p_mvp is null then
    delete from public.mvp_votes where match_id = p_match_id and voter_id = c.caller_id;
  else
    insert into public.mvp_votes (match_id, voter_id, player_id) values (p_match_id, c.caller_id, p_mvp)
    on conflict (match_id, voter_id) do update set player_id = excluded.player_id;
  end if;

  if p_intensity is null and p_fun is null then
    delete from public.match_feedback where match_id = p_match_id and player_id = c.caller_id;
  else
    insert into public.match_feedback (match_id, player_id, intensity, fun) values (p_match_id, c.caller_id, p_intensity, p_fun)
    on conflict (match_id, player_id) do update set intensity = excluded.intensity, fun = excluded.fun;
  end if;

  -- Hanno votato tutti i giocatori (gli esterni non votano): inutile aspettare le 48 ore.
  select count(*) into v_roster
  from public.match_teams t join public.profiles p on p.id = t.player_id
  where t.match_id = p_match_id and not p.is_guest;
  if v_roster >= 2 and (select count(distinct rater_id) from public.ratings where match_id = p_match_id) >= v_roster then
    update public.matches set ratings_close_at = now(), updated_at = now() where id = p_match_id and ratings_close_at > now();
    perform public.finalize_match(p_match_id);
  end if;
end;
$$;

-- get_match_summary e' la versione della 0006: "roster" (quanti devono votare) non conta gli esterni.
create or replace function public.get_match_summary(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_closed boolean;
begin
  if not public.is_active_member() then
    raise exception 'Accesso riservato ai membri attivi' using errcode = '42501';
  end if;
  select * into m from public.matches where id = p_match_id;
  if not found then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
  v_closed := m.finalized_at is not null;

  return jsonb_build_object(
    'closed', v_closed,
    'voters', (select count(distinct rater_id) from public.ratings where match_id = p_match_id),
    'roster', (select count(*) from public.match_teams t join public.profiles p on p.id = t.player_id
               where t.match_id = p_match_id and not p.is_guest),
    'players', case when not v_closed then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'player_id', t.player_id,
        'ratings', s.n,
        'overall', case when s.n >= 3 then round(s.overall, 1) end,
        'technique', case when s.n >= 3 then round(s.technique, 1) end,
        'tactics', case when s.n >= 3 then round(s.tactics, 1) end,
        'effort', case when s.n >= 3 then round(s.effort, 1) end,
        'fair_play', case when s.n >= 3 then round(s.fair_play, 1) end,
        'performance', case when s.n >= 3 then round(s.performance, 1) end,
        'mvp_votes', (select count(*) from public.mvp_votes mv where mv.match_id = p_match_id and mv.player_id = t.player_id)))
      from public.match_teams t
      cross join lateral (
        select count(*) as n, avg(x.overall) as overall,
               avg(coalesce(x.technique, x.overall)) as technique, avg(coalesce(x.tactics, x.overall)) as tactics,
               avg(coalesce(x.effort, x.overall)) as effort, avg(coalesce(x.fair_play, x.overall)) as fair_play,
               avg(coalesce(x.performance, x.overall)) as performance
        from public.ratings x where x.match_id = p_match_id and x.ratee_id = t.player_id
      ) s
      where t.match_id = p_match_id), '[]'::jsonb) end,
    'feedback', (
      select jsonb_build_object(
        'count', count(*),
        'intensity', case when v_closed and count(intensity) >= 3 then round(avg(intensity), 1) end,
        'intensity_count', count(intensity),
        'fun', case when v_closed and count(fun) >= 3 then round(avg(fun), 1) end,
        'fun_count', count(fun))
      from public.match_feedback where match_id = p_match_id)
  );
end;
$$;
