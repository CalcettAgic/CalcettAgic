-- AGIC FOOTBALL CLUB - Step 3: risultato, gol/autogol, MVP votato, valutazioni post-partita, aggiornamento Overall.
-- Fasi di una partita (status = 'scheduled'):
--   prima del risultato -> risultato inserito (result_at) e votazioni aperte fino a ratings_close_at -> chiusa (finalized_at).
-- Dopo il risultato squadre e presenze sono bloccate: le squadre salvate (match_teams) sono il roster ufficiale.
-- Privacy: i voti singoli non sono leggibili da nessun altro; si vedono solo medie con almeno 3 voti.

alter table public.matches
  add column score_a smallint check (score_a between 0 and 99),
  add column score_b smallint check (score_b between 0 and 99),
  add column result_at timestamptz,
  add column result_by uuid references public.profiles (id) on delete set null,
  add column ratings_close_at timestamptz,
  add column finalized_at timestamptz,
  add column mvp_id uuid references public.profiles (id) on delete set null,
  add constraint matches_result_complete check ((score_a is null) = (score_b is null) and (score_a is null) = (result_at is null));

alter table public.attribute_history
  add column match_id uuid references public.matches (id) on delete set null,
  add column changes jsonb;

create table public.match_player_stats (
  match_id  uuid not null references public.matches (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  goals     smallint not null default 0 check (goals between 0 and 50),
  own_goals smallint not null default 0 check (own_goals between 0 and 50),
  primary key (match_id, player_id)
);

create table public.ratings (
  match_id    uuid not null references public.matches (id) on delete cascade,
  rater_id    uuid not null references public.profiles (id) on delete cascade,
  ratee_id    uuid not null references public.profiles (id) on delete cascade,
  overall     smallint not null check (overall between 1 and 10),
  -- Sotto-voti facoltativi: null = "uguale al voto generale" (lo seguono anche se il generale cambia).
  technique   smallint check (technique between 1 and 10),
  tactics     smallint check (tactics between 1 and 10),
  effort      smallint check (effort between 1 and 10),
  fair_play   smallint check (fair_play between 1 and 10),
  performance smallint check (performance between 1 and 10),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (match_id, rater_id, ratee_id),
  check (rater_id <> ratee_id)
);
create index ratings_ratee_idx on public.ratings (ratee_id);

create table public.mvp_votes (
  match_id  uuid not null references public.matches (id) on delete cascade,
  voter_id  uuid not null references public.profiles (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  primary key (match_id, voter_id),
  check (voter_id <> player_id)
);

create table public.match_feedback (
  match_id  uuid not null references public.matches (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  intensity smallint check (intensity between 1 and 5),
  fun       smallint check (fun between 1 and 5),
  primary key (match_id, player_id)
);

-- ---------------------------------------------------------------- RLS
alter table public.match_player_stats enable row level security;
alter table public.ratings enable row level security;
alter table public.mvp_votes enable row level security;
alter table public.match_feedback enable row level security;

revoke all on public.match_player_stats, public.ratings, public.mvp_votes, public.match_feedback from anon, authenticated;
grant select on public.match_player_stats, public.ratings, public.mvp_votes, public.match_feedback to authenticated;

create policy match_player_stats_select on public.match_player_stats
  for select to authenticated using ((select public.is_active_member()));
-- Ognuno vede solo ciò che ha dato lui (per poterlo correggere).
create policy ratings_select_own on public.ratings
  for select to authenticated using (rater_id = (select auth.uid()) and (select public.is_active_member()));
create policy mvp_votes_select_own on public.mvp_votes
  for select to authenticated using (voter_id = (select auth.uid()) and (select public.is_active_member()));
create policy match_feedback_select_own on public.match_feedback
  for select to authenticated using (player_id = (select auth.uid()) and (select public.is_active_member()));

-- ---------------------------------------------------------------- dopo il risultato la partita non si gestisce più
create or replace function private.lock_managed_match(p_match_id uuid)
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
  if m.result_at is not null then
    raise exception 'Il risultato è già stato inserito: squadre e presenze sono bloccate' using errcode = '22023';
  end if;
  return m;
end;
$$;

revoke all on function private.lock_managed_match(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- risultato
-- p_stats: [{"player_id", "goals", "own_goals"}] solo per i giocatori in squadra (facoltativo).
-- p_teams_version: matches.teams_updated_at letto dal form; se le squadre sono cambiate nel frattempo, si rifiuta.
-- Il primo inserimento apre le votazioni per 48 ore; si può correggere finché la partita non è chiusa.
create function public.set_match_result(
  p_match_id uuid, p_teams_version timestamptz, p_score_a integer, p_score_b integer, p_stats jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
  v_goals_a integer;
  v_goals_b integer;
begin
  c := private.lock_active_caller();
  m := private.lock_match(p_match_id);

  if m.created_by is distinct from c.caller_id and not c.caller_is_admin then
    raise exception 'Solo l''organizzatore o un admin può inserire il risultato' using errcode = '42501';
  end if;
  if m.teams_updated_at is distinct from p_teams_version then
    raise exception 'Le squadre sono state modificate: ricarica la pagina e controlla il risultato' using errcode = '40001';
  end if;
  if m.status = 'cancelled' then
    raise exception 'La partita è annullata' using errcode = '22023';
  end if;
  if m.finalized_at is not null then
    raise exception 'La partita è chiusa: il risultato non si può più modificare' using errcode = '22023';
  end if;
  if now() < m.starts_at then
    raise exception 'La partita non è ancora iniziata' using errcode = '22023';
  end if;
  if p_score_a is null or p_score_b is null or p_score_a not between 0 and 99 or p_score_b not between 0 and 99 then
    raise exception 'Risultato non valido' using errcode = '22023';
  end if;
  if m.result_at is null and (
       not exists (select 1 from public.match_teams where match_id = p_match_id)
       or exists (select 1 from public.attendances a
                  where a.match_id = p_match_id and a.status = 'confirmed'
                    and not exists (select 1 from public.match_teams t where t.match_id = p_match_id and t.player_id = a.player_id))
       or exists (select 1 from public.match_teams t
                  where t.match_id = p_match_id
                    and not exists (select 1 from public.attendances a
                                    where a.match_id = p_match_id and a.player_id = t.player_id and a.status = 'confirmed'))) then
    raise exception 'Prima di inserire il risultato salva squadre aggiornate con tutti i confermati' using errcode = '22023';
  end if;

  if p_stats is not null and jsonb_typeof(p_stats) <> 'array' then
    raise exception 'Marcatori non validi' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer)
    where s.player_id is null
       or coalesce(s.goals, 0) not between 0 and 50 or coalesce(s.own_goals, 0) not between 0 and 50
       or not exists (select 1 from public.match_teams t where t.match_id = p_match_id and t.player_id = s.player_id)
  ) then
    raise exception 'Marcatori non validi: solo giocatori in squadra, valori tra 0 e 50' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer))
     <> (select count(distinct s.player_id) from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer)) then
    raise exception 'Un giocatore compare più volte tra i marcatori' using errcode = '22023';
  end if;

  -- Gol della squadra A = gol dei giocatori A + autogol dei giocatori B (e viceversa). Non possono superare il risultato.
  select
    coalesce(sum(case when t.team = 'A' then coalesce(s.goals, 0) else coalesce(s.own_goals, 0) end), 0),
    coalesce(sum(case when t.team = 'B' then coalesce(s.goals, 0) else coalesce(s.own_goals, 0) end), 0)
  into v_goals_a, v_goals_b
  from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer)
  join public.match_teams t on t.match_id = p_match_id and t.player_id = s.player_id;
  if v_goals_a > p_score_a or v_goals_b > p_score_b then
    raise exception 'I gol dei marcatori superano il risultato' using errcode = '22023';
  end if;

  delete from public.match_player_stats where match_id = p_match_id;
  insert into public.match_player_stats (match_id, player_id, goals, own_goals)
  select p_match_id, s.player_id, coalesce(s.goals, 0), coalesce(s.own_goals, 0)
  from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer)
  where coalesce(s.goals, 0) > 0 or coalesce(s.own_goals, 0) > 0;

  update public.matches
  set score_a = p_score_a,
      score_b = p_score_b,
      result_at = coalesce(result_at, now()),
      result_by = c.caller_id,
      ratings_close_at = coalesce(ratings_close_at, now() + interval '48 hours'),
      updated_at = now()
  where id = p_match_id;
end;
$$;

-- ---------------------------------------------------------------- votazioni
-- p_ratings: [{"player_id", "overall", "technique", "tactics", "effort", "fair_play", "performance"}] (1-10).
-- Si può votare solo chi ha giocato, mai sé stessi; si può correggere fino alla chiusura.
create function public.submit_ratings(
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
       or not exists (select 1 from public.match_teams t where t.match_id = p_match_id and t.player_id = r.player_id)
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
  -- Il voto generale è obbligatorio per tutti gli altri giocatori della partita.
  if (select count(*) from jsonb_array_elements(p_ratings))
     <> (select count(*) from public.match_teams where match_id = p_match_id and player_id <> c.caller_id) then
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
end;
$$;

-- ---------------------------------------------------------------- chiusura e aggiornamento Overall
-- Idempotente. La può avviare qualsiasi membro attivo dopo la scadenza (l'app lo fa in automatico).
-- Per ogni giocatore con almeno 3 voti e caratteristiche già impostate:
--   media prudente = (somma voti + 5 * 6) / (n + 5)  -> pochi voti restano vicini a 6;
--   delta = (media - 6) * 10 / (10 + partite già chiuse), limitato a +/-2;
--   tecnica -> tiro, passaggio, dribbling; tattica -> visione, difesa. Le altre le gestisce l'admin.
-- MVP: più voti; a parità la media voto più alta; se ancora pari nessun MVP.
create function public.finalize_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
  r record;
  v_games integer;
  v_k numeric;
  v_tech numeric;
  v_tact numeric;
  pa public.player_attributes;
  v_new jsonb;
  v_mvp uuid;
  v_ids uuid[];
  v_votes bigint[];
  v_avgs numeric[];
begin
  c := private.lock_active_caller();
  m := private.lock_match(p_match_id);

  if m.finalized_at is not null then
    return;
  end if;
  if m.result_at is null or now() < m.ratings_close_at then
    raise exception 'Le votazioni non sono ancora chiuse' using errcode = '22023';
  end if;

  for r in
    select t.player_id,
           count(x.rater_id) as n,
           sum(coalesce(x.technique, x.overall)) as sum_tech,
           sum(coalesce(x.tactics, x.overall)) as sum_tact
    from public.match_teams t
    left join public.ratings x on x.match_id = t.match_id and x.ratee_id = t.player_id
    where t.match_id = p_match_id
    group by t.player_id
  loop
    continue when r.n < 3;
    select * into pa from public.player_attributes where player_id = r.player_id for update;
    continue when not found;

    select count(*) into v_games
    from public.match_teams t2
    join public.matches m2 on m2.id = t2.match_id
    where t2.player_id = r.player_id and m2.finalized_at is not null;

    v_k := 10.0 / (10 + v_games);
    v_tech := greatest(-2, least(2, ((r.sum_tech + 30.0) / (r.n + 5) - 6) * v_k));
    v_tact := greatest(-2, least(2, ((r.sum_tact + 30.0) / (r.n + 5) - 6) * v_k));

    update public.player_attributes upd
    set shooting  = greatest(1, least(99, round(upd.shooting + v_tech, 1))),
        passing   = greatest(1, least(99, round(upd.passing + v_tech, 1))),
        dribbling = greatest(1, least(99, round(upd.dribbling + v_tech, 1))),
        vision    = greatest(1, least(99, round(upd.vision + v_tact, 1))),
        defending = greatest(1, least(99, round(upd.defending + v_tact, 1))),
        updated_at = now()
    where upd.player_id = r.player_id
    returning to_jsonb(upd.*) - 'player_id' - 'updated_at' - 'updated_by' into v_new;

    insert into public.attribute_history (player_id, attributes, reason, changed_by, match_id, changes)
    values (r.player_id, v_new, 'match', null, p_match_id,
            jsonb_build_object('technique', round(v_tech, 2), 'tactics', round(v_tact, 2), 'ratings', r.n));
  end loop;

  -- I primi due della classifica MVP: se sono pari (stessi voti e stessa media) nessun MVP.
  select array_agg(v.player_id order by v.votes desc, v.avg_overall desc nulls last),
         array_agg(v.votes order by v.votes desc, v.avg_overall desc nulls last),
         array_agg(coalesce(v.avg_overall, 0) order by v.votes desc, v.avg_overall desc nulls last)
  into v_ids, v_votes, v_avgs
  from (
    select mv.player_id,
           count(*) as votes,
           (select avg(x.overall) from public.ratings x where x.match_id = p_match_id and x.ratee_id = mv.player_id) as avg_overall
    from public.mvp_votes mv
    where mv.match_id = p_match_id
    group by mv.player_id
  ) v;

  if v_ids is not null then
    v_mvp := v_ids[1];
    if array_length(v_ids, 1) > 1 and v_votes[1] = v_votes[2] and v_avgs[1] = v_avgs[2] then
      v_mvp := null;
    end if;
  end if;

  update public.matches set finalized_at = now(), mvp_id = v_mvp, updated_at = now() where id = p_match_id;
end;
$$;

-- ---------------------------------------------------------------- riepilogo (solo aggregati)
-- Mentre si vota si vede solo QUANTI hanno votato: medie e conteggi per giocatore cambierebbero
-- a ogni voto e, confrontando due letture, rivelerebbero il voto del singolo.
-- A partita chiusa: medie per giocatore con almeno 3 voti, voti MVP, feedback con almeno 3 risposte per voce.
create function public.get_match_summary(p_match_id uuid)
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
    'roster', (select count(*) from public.match_teams where match_id = p_match_id),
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

-- ---------------------------------------------------------------- permessi RPC
revoke execute on function public.set_match_result(uuid, timestamptz, integer, integer, jsonb) from public, anon;
revoke execute on function public.submit_ratings(uuid, jsonb, uuid, integer, integer) from public, anon;
revoke execute on function public.finalize_match(uuid) from public, anon;
revoke execute on function public.get_match_summary(uuid) from public, anon;
grant execute on function public.set_match_result(uuid, timestamptz, integer, integer, jsonb) to authenticated;
grant execute on function public.submit_ratings(uuid, jsonb, uuid, integer, integer) to authenticated;
grant execute on function public.finalize_match(uuid) to authenticated;
grant execute on function public.get_match_summary(uuid) to authenticated;
