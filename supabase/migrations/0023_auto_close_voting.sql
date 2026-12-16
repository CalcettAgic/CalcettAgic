-- CalcettAgic - Step 5.8: chiusura automatica delle votazioni quando hanno votato tutti.
-- submit_ratings e' la versione della 0006; in fondo, se ogni giocatore della partita ha dato i suoi voti, la partita si chiude subito
-- come farebbe lo scadere delle 48 ore (aggiorna le valutazioni, elegge l'MVP, calcola il Match Quality).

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

  -- Hanno votato tutti: inutile aspettare le 48 ore.
  select count(*) into v_roster from public.match_teams where match_id = p_match_id;
  if v_roster >= 2 and (select count(distinct rater_id) from public.ratings where match_id = p_match_id) >= v_roster then
    update public.matches set ratings_close_at = now(), updated_at = now() where id = p_match_id and ratings_close_at > now();
    perform public.finalize_match(p_match_id);
  end if;
end;
$$;
