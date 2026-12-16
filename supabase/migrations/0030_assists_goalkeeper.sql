-- CalcettAgic - Step 5.14: assist e gol subiti dal portiere di turno.
--   * match_player_stats.assists: assist del giocatore (facoltativo, come i gol).
--   * match_player_stats.conceded: gol subiti mentre era in porta (null = non registrato; 0 = porta inviolata nel suo turno).
--     Il portiere ruota a turni: lo registra chi inserisce il risultato, solo per i giocatori che hanno fatto un turno in porta.
-- set_match_result e' la versione della 0010 con i due campi in piu'. Controlli: gli assist di una squadra non superano i suoi gol,
-- i gol subiti dai portieri di una squadra non superano i gol dell'avversario. get_leaderboard e get_player_history espongono i nuovi totali.
-- Assist e gol subiti NON incidono sulle caratteristiche: servono solo per le classifiche.

alter table public.match_player_stats
  add column assists smallint not null default 0 check (assists between 0 and 50),
  add column conceded smallint check (conceded is null or conceded between 0 and 99);

create or replace function public.set_match_result(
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
  v_assists_a integer;
  v_assists_b integer;
  v_conceded_a integer;
  v_conceded_b integer;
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
  if m.result_at is not null and now() >= m.ratings_close_at then
    raise exception 'Le votazioni sono chiuse: il risultato non si può più modificare' using errcode = '22023';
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
    select 1 from jsonb_to_recordset(coalesce(p_stats, '[]'))
      as s(player_id uuid, goals integer, own_goals integer, assists integer, conceded integer)
    where s.player_id is null
       or coalesce(s.goals, 0) not between 0 and 50 or coalesce(s.own_goals, 0) not between 0 and 50
       or coalesce(s.assists, 0) not between 0 and 50 or (s.conceded is not null and s.conceded not between 0 and 99)
       or not exists (select 1 from public.match_teams t where t.match_id = p_match_id and t.player_id = s.player_id)
  ) then
    raise exception 'Marcatori non validi: solo giocatori in squadra, valori entro i limiti' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid))
     <> (select count(distinct s.player_id) from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid)) then
    raise exception 'Un giocatore compare più volte tra i marcatori' using errcode = '22023';
  end if;

  -- Gol della squadra A = gol dei giocatori A + autogol dei giocatori B (e viceversa). Non possono superare il risultato.
  select
    coalesce(sum(case when t.team = 'A' then coalesce(s.goals, 0) else coalesce(s.own_goals, 0) end), 0),
    coalesce(sum(case when t.team = 'B' then coalesce(s.goals, 0) else coalesce(s.own_goals, 0) end), 0),
    coalesce(sum(case when t.team = 'A' then coalesce(s.assists, 0) else 0 end), 0),
    coalesce(sum(case when t.team = 'B' then coalesce(s.assists, 0) else 0 end), 0),
    coalesce(sum(case when t.team = 'A' then coalesce(s.conceded, 0) else 0 end), 0),
    coalesce(sum(case when t.team = 'B' then coalesce(s.conceded, 0) else 0 end), 0)
  into v_goals_a, v_goals_b, v_assists_a, v_assists_b, v_conceded_a, v_conceded_b
  from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer, assists integer, conceded integer)
  join public.match_teams t on t.match_id = p_match_id and t.player_id = s.player_id;
  if v_goals_a > p_score_a or v_goals_b > p_score_b then
    raise exception 'I gol dei marcatori superano il risultato' using errcode = '22023';
  end if;
  if v_assists_a > p_score_a or v_assists_b > p_score_b then
    raise exception 'Gli assist superano i gol della squadra' using errcode = '22023';
  end if;
  if v_conceded_a > p_score_b or v_conceded_b > p_score_a then
    raise exception 'I gol subiti dai portieri superano i gol degli avversari' using errcode = '22023';
  end if;

  delete from public.match_player_stats where match_id = p_match_id;
  insert into public.match_player_stats (match_id, player_id, goals, own_goals, assists, conceded)
  select p_match_id, s.player_id, coalesce(s.goals, 0), coalesce(s.own_goals, 0), coalesce(s.assists, 0), s.conceded
  from jsonb_to_recordset(coalesce(p_stats, '[]')) as s(player_id uuid, goals integer, own_goals integer, assists integer, conceded integer)
  where coalesce(s.goals, 0) > 0 or coalesce(s.own_goals, 0) > 0 or coalesce(s.assists, 0) > 0 or s.conceded is not null;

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

-- Classifiche: come nella 0008, con assist e gol subiti da portiere (solo dai turni registrati).
create or replace function public.get_leaderboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_member() then
    raise exception 'Accesso riservato ai membri attivi' using errcode = '42501';
  end if;

  return coalesce((
    with played as (
      select t.player_id, t.team, m.id as match_id, m.score_a, m.score_b
      from public.match_teams t
      join public.matches m on m.id = t.match_id
      where m.status = 'scheduled' and m.result_at is not null
    ),
    res as (
      select player_id,
             count(*) as games,
             count(*) filter (where (team = 'A' and score_a > score_b) or (team = 'B' and score_b > score_a)) as wins,
             count(*) filter (where score_a = score_b) as draws,
             count(*) filter (where (team = 'A' and score_a < score_b) or (team = 'B' and score_b < score_a)) as losses
      from played group by player_id
    ),
    scored as (
      select s.player_id, sum(s.goals) as goals, sum(s.own_goals) as own_goals, sum(s.assists) as assists,
             coalesce(sum(s.conceded), 0) as conceded, count(s.conceded) as gk_turns
      from public.match_player_stats s
      join public.matches m on m.id = s.match_id
      where m.status = 'scheduled' and m.result_at is not null
      group by s.player_id
    ),
    mvps as (
      select mvp_id as player_id, count(*) as mvps
      from public.matches where mvp_id is not null and status = 'scheduled'
      group by mvp_id
    ),
    rated as (
      select x.ratee_id as player_id, avg(x.a) as avg_rating, avg(x.f) as avg_fair, count(*) as rated_matches
      from (
        select r.ratee_id, r.match_id, avg(r.overall) as a, avg(coalesce(r.fair_play, r.overall)) as f
        from public.ratings r
        join public.matches m on m.id = r.match_id and m.finalized_at is not null
        group by r.ratee_id, r.match_id
        having count(*) >= 3
      ) x
      group by x.ratee_id
    ),
    declined as (
      select a.player_id, count(*) as declined
      from public.attendances a where a.status = 'declined' and a.declined_by_self
      group by a.player_id
    )
    select jsonb_agg(jsonb_build_object(
      'player_id', p.id,
      'games', coalesce(res.games, 0),
      'wins', coalesce(res.wins, 0),
      'draws', coalesce(res.draws, 0),
      'losses', coalesce(res.losses, 0),
      'goals', coalesce(scored.goals, 0),
      'own_goals', coalesce(scored.own_goals, 0),
      'assists', coalesce(scored.assists, 0),
      'conceded', coalesce(scored.conceded, 0),
      'gk_turns', coalesce(scored.gk_turns, 0),
      'mvps', coalesce(mvps.mvps, 0),
      'avg_rating', round(rated.avg_rating, 2),
      'avg_fair_play', round(rated.avg_fair, 2),
      'rated_matches', coalesce(rated.rated_matches, 0),
      'declined', coalesce(declined.declined, 0)))
    from public.profiles p
    left join res on res.player_id = p.id
    left join scored on scored.player_id = p.id
    left join mvps on mvps.player_id = p.id
    left join rated on rated.player_id = p.id
    left join declined on declined.player_id = p.id
    where p.status = 'active'
  ), '[]'::jsonb);
end;
$$;

-- Ultime partite di un giocatore: come nella 0008, con assist e gol subiti da portiere.
create or replace function public.get_player_history(p_player_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_member() then
    raise exception 'Accesso riservato ai membri attivi' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(h order by h.starts_at desc)
    from (
      select m.id as match_id,
             m.starts_at,
             t.team,
             m.score_a,
             m.score_b,
             (m.mvp_id = p_player_id) as mvp,
             m.match_quality,
             coalesce(s.goals, 0) as goals,
             coalesce(s.own_goals, 0) as own_goals,
             coalesce(s.assists, 0) as assists,
             s.conceded,
             case when m.finalized_at is not null then (
               select round(avg(r.overall), 1)
               from public.ratings r
               where r.match_id = m.id and r.ratee_id = p_player_id
               having count(*) >= 3) end as rating
      from public.match_teams t
      join public.matches m on m.id = t.match_id
      left join public.match_player_stats s on s.match_id = m.id and s.player_id = t.player_id
      where t.player_id = p_player_id and m.status = 'scheduled' and m.result_at is not null
      order by m.starts_at desc
      limit 30
    ) h
  ), '[]'::jsonb);
end;
$$;
