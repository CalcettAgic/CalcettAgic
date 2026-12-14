-- AGIC FOOTBALL CLUB - Step 4: Match Quality, statistiche e classifiche.
-- Tutto calcolato dal database sui dati reali (nessun valore inserito a mano).
-- Privacy: le medie voto si usano solo da partite chiuse e con almeno 3 voti per giocatore.

-- ---------------------------------------------------------------- Match Quality (1-100)
alter table public.matches
  add column match_quality smallint check (match_quality between 1 and 100);

-- Componenti (0-1) con pesi; quelle senza dati sufficienti si escludono e i pesi si ridistribuiscono:
--   equilibrio 20  (1 - differenza reti / 6)
--   gol 15         (ottimo tra 1,2 e 2,4 gol per giocatore di una squadra: 6-12 in un 5 vs 5)
--   voti 25        (media dei giocatori con almeno 3 voti)
--   fair play 10   (idem, sui voti di fair play; se vuoto vale il voto generale)
--   intensità 15, divertimento 15 (media del feedback, con almeno 3 risposte per voce)
create function private.match_quality(p_match_id uuid)
returns smallint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_sum numeric := 0;
  v_weight numeric := 0;
  v_goals integer;
  v_lo numeric;
  v_hi numeric;
  v_rating numeric;
  v_fair numeric;
  v_int numeric;
  v_int_n integer;
  v_fun numeric;
  v_fun_n integer;
begin
  select * into m from public.matches where id = p_match_id;
  if not found or m.score_a is null then
    return null;
  end if;

  v_sum := v_sum + 20 * greatest(0, 1 - abs(m.score_a - m.score_b)::numeric / 6);
  v_weight := v_weight + 20;

  v_goals := m.score_a + m.score_b;
  v_lo := 1.2 * m.players_per_team;
  v_hi := 2.4 * m.players_per_team;
  v_sum := v_sum + 15 * case
    when v_goals < v_lo then v_goals / v_lo
    when v_goals <= v_hi then 1
    else greatest(0, 1 - (v_goals - v_hi) / v_hi)
  end;
  v_weight := v_weight + 15;

  select avg(p.a), avg(p.f)
  into v_rating, v_fair
  from (
    select avg(x.overall) as a, avg(coalesce(x.fair_play, x.overall)) as f
    from public.ratings x
    where x.match_id = p_match_id
    group by x.ratee_id
    having count(*) >= 3
  ) p;
  if v_rating is not null then
    v_sum := v_sum + 25 * (v_rating - 1) / 9 + 10 * (v_fair - 1) / 9;
    v_weight := v_weight + 35;
  end if;

  select avg(intensity), count(intensity), avg(fun), count(fun)
  into v_int, v_int_n, v_fun, v_fun_n
  from public.match_feedback where match_id = p_match_id;
  if v_int_n >= 3 then
    v_sum := v_sum + 15 * (v_int - 1) / 4;
    v_weight := v_weight + 15;
  end if;
  if v_fun_n >= 3 then
    v_sum := v_sum + 15 * (v_fun - 1) / 4;
    v_weight := v_weight + 15;
  end if;

  return greatest(1, least(100, round(100 * v_sum / v_weight)))::smallint;
end;
$$;

revoke all on function private.match_quality(uuid) from public, anon, authenticated;

-- Calcolato una sola volta, nel momento in cui la partita viene chiusa.
create function private.set_match_quality()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.finalized_at is not null and old.finalized_at is null then
    new.match_quality := private.match_quality(new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.set_match_quality() from public, anon, authenticated;

create trigger matches_set_quality
  before update on public.matches
  for each row execute function private.set_match_quality();

-- Partite già chiuse prima di questa migrazione.
update public.matches set match_quality = private.match_quality(id) where finalized_at is not null;

-- ---------------------------------------------------------------- "Non partecipo" dato dal giocatore
-- Il "Fantasma" conta solo le risposte date dal giocatore stesso: rimozioni dell'organizzatore e
-- ritiri automatici per disattivazione dell'account non contano. Chi agisce lo dice auth.uid().
alter table public.attendances add column declined_by_self boolean not null default false;
-- Righe già presenti: non si può sapere chi le ha create, si assume il giocatore.
update public.attendances set declined_by_self = true where status = 'declined';

create function private.set_declined_by_self()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.declined_by_self := new.status = 'declined' and auth.uid() is not distinct from new.player_id;
  return new;
end;
$$;

revoke all on function private.set_declined_by_self() from public, anon, authenticated;

create trigger attendances_set_declined_by_self
  before insert or update of status on public.attendances
  for each row execute function private.set_declined_by_self();

-- ---------------------------------------------------------------- classifiche
-- "Partite giocate" = partite con risultato inserito. Medie voto e fair play solo da partite chiuse,
-- con almeno 3 voti per giocatore in quella partita.
create function public.get_leaderboard()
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
      select s.player_id, sum(s.goals) as goals, sum(s.own_goals) as own_goals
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

-- Ultime partite di un giocatore (con risultato inserito).
create function public.get_player_history(p_player_id uuid)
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

-- Prima e ultima fotografia delle caratteristiche di ogni giocatore attivo: bastano per "Più migliorato"
-- senza scaricare tutta la cronologia.
create function public.get_attribute_extremes()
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
    select jsonb_agg(jsonb_build_object(
      'player_id', f.player_id,
      'first', f.attributes, 'first_at', f.changed_at,
      'last', l.attributes, 'last_at', l.changed_at))
    from (select distinct on (h.player_id) h.player_id, h.attributes, h.changed_at
          from public.attribute_history h order by h.player_id, h.changed_at asc, h.id asc) f
    join (select distinct on (h.player_id) h.player_id, h.attributes, h.changed_at
          from public.attribute_history h order by h.player_id, h.changed_at desc, h.id desc) l
      on l.player_id = f.player_id
    join public.profiles p on p.id = f.player_id and p.status = 'active'
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.get_leaderboard() from public, anon;
revoke execute on function public.get_player_history(uuid) from public, anon;
revoke execute on function public.get_attribute_extremes() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;
grant execute on function public.get_player_history(uuid) to authenticated;
grant execute on function public.get_attribute_extremes() to authenticated;
