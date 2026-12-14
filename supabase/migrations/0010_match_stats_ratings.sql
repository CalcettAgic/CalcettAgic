-- AGIC FOOTBALL CLUB - Step 4.6: a fine partita contano anche i gol fatti e subiti.
-- Si somma ai voti dei colleghi (che restano come prima: servono almeno 3 voti). Vale solo per le partite chiuse da ora in poi.
--
-- Il ruolo che conta è la posizione in campo (slot del modulo), non il ruolo preferito. Lo slot 0 è la porta a turno: niente
-- bonus per tiro e difesa (solo gli autogol contano). Tutto è scalato da K = 10 / (10 + partite già chiuse), come per i voti.
--   Tiro:     (gol - previsti) * 0.5, solo in positivo (non segnare dice poco), massimo +1. Previsti: ATT 0.8, CEN 0.4, DIF 0.15.
--             Il dribbling segue il tiro al 30%.
--   Difesa:   ((gol totali / 2) - gol subiti dalla squadra) * 0.2, da -0.5 a +0.8, +0.3 se la porta resta inviolata;
--             peso DIF 1, CEN 0.4, ATT 0.1. Confronto con la media della partita: le squadre sono già bilanciate per forza.
--   Autogol:  -0.3 alla difesa per ogni autogol (massimo -0.6).
-- Il cambio totale di una caratteristica resta limitato a +/-2 per partita.
-- Gol e marcatori li inserisce una sola persona (organizzatore o admin): per questo contano solo se almeno 3 giocatori hanno
-- votato la partita, e il risultato non si corregge più dopo la scadenza delle votazioni.

-- Settore di uno slot (stessa regola di formations.js): slot 0 = porta, prima linea = difesa, ultima = attacco, le altre = centrocampo.
create function private.slot_sector(p_formation text, p_slot integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_lines integer[];
  v_acc integer := 0;
  i integer;
begin
  if p_slot = 0 then
    return 'GK';
  end if;
  if p_formation is null or p_formation !~ '^[1-9](-[1-9]){0,3}$' then
    return null;
  end if;
  v_lines := string_to_array(p_formation, '-')::integer[];
  for i in 1..array_length(v_lines, 1) loop
    v_acc := v_acc + v_lines[i];
    if p_slot <= v_acc then
      if array_length(v_lines, 1) = 1 then
        return 'MID';
      elsif i = 1 then
        return 'DEF';
      elsif i = array_length(v_lines, 1) then
        return 'FWD';
      end if;
      return 'MID';
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function private.slot_sector(text, integer) from public, anon, authenticated;

-- Idempotente. La può avviare qualsiasi membro attivo dopo la scadenza (l'app lo fa in automatico).
-- MVP: più voti; a parità la media voto più alta; se ancora pari nessun MVP.
create or replace function public.finalize_match(p_match_id uuid)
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
  v_voted boolean;
  v_tech numeric;
  v_tact numeric;
  v_sector text;
  v_conceded integer;
  v_total integer;
  v_exp numeric;
  v_w numeric;
  v_gs numeric;
  v_gd numeric;
  v_gdef numeric;
  v_d_shoot numeric;
  v_d_drib numeric;
  v_d_def numeric;
  v_voters integer;
  v_ns numeric;
  v_nd numeric;
  v_ndef numeric;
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

  v_total := m.score_a + m.score_b;
  -- Gol e marcatori li inserisce una sola persona: contano solo se almeno 3 giocatori hanno votato la partita.
  select count(distinct rater_id) into v_voters from public.ratings where match_id = p_match_id;

  for r in
    select t.player_id, t.team, t.slot,
           coalesce(ps.goals, 0) as goals,
           coalesce(ps.own_goals, 0) as own_goals,
           count(x.rater_id) as n,
           sum(coalesce(x.technique, x.overall)) as sum_tech,
           sum(coalesce(x.tactics, x.overall)) as sum_tact
    from public.match_teams t
    left join public.match_player_stats ps on ps.match_id = t.match_id and ps.player_id = t.player_id
    left join public.ratings x on x.match_id = t.match_id and x.ratee_id = t.player_id
    where t.match_id = p_match_id
    group by t.player_id, t.team, t.slot, ps.goals, ps.own_goals
    order by t.player_id
  loop
    select * into pa from public.player_attributes where player_id = r.player_id for update;
    continue when not found;

    select count(*) into v_games
    from public.match_teams t2
    join public.matches m2 on m2.id = t2.match_id
    where t2.player_id = r.player_id and m2.finalized_at is not null;

    v_k := 10.0 / (10 + v_games);

    -- Voti: media prudente (pochi voti restano vicini a 6).
    v_voted := r.n >= 3;
    v_tech := 0;
    v_tact := 0;
    if v_voted then
      v_tech := ((r.sum_tech + 30.0) / (r.n + 5) - 6) * v_k;
      v_tact := ((r.sum_tact + 30.0) / (r.n + 5) - 6) * v_k;
    end if;

    -- Gol fatti e subiti, in base alla posizione in campo.
    v_sector := private.slot_sector(case r.team when 'A' then m.formation_a else m.formation_b end, r.slot);
    v_conceded := case r.team when 'A' then m.score_b else m.score_a end;
    v_gs := 0;
    v_gd := 0;
    v_gdef := 0;
    if v_voters >= 3 and v_sector in ('DEF', 'MID', 'FWD') then
      v_exp := case v_sector when 'FWD' then 0.8 when 'MID' then 0.4 else 0.15 end;
      v_w := case v_sector when 'DEF' then 1.0 when 'MID' then 0.4 else 0.1 end;
      v_gs := greatest(0, least(1, (r.goals - v_exp) * 0.5)) * v_k;
      v_gd := v_gs * 0.3;
      v_gdef := greatest(-0.5, least(0.8,
                  (v_total / 2.0 - v_conceded) * 0.2 + case when v_conceded = 0 then 0.3 else 0 end)) * v_w * v_k;
    end if;
    if v_voters >= 3 then
      v_gdef := v_gdef - least(0.6, r.own_goals * 0.3) * v_k;
    end if;

    v_d_shoot := greatest(-2, least(2, v_tech + v_gs));
    v_d_drib := greatest(-2, least(2, v_tech + v_gd));
    v_d_def := greatest(-2, least(2, v_tact + v_gdef));
    v_tech := greatest(-2, least(2, v_tech));
    v_tact := greatest(-2, least(2, v_tact));

    v_ns := greatest(1, least(99, round(pa.shooting + v_d_shoot, 1)));
    v_nd := greatest(1, least(99, round(pa.dribbling + v_d_drib, 1)));
    v_ndef := greatest(1, least(99, round(pa.defending + v_d_def, 1)));
    -- Senza voti, se dopo l'arrotondamento non cambia nessun valore non si scrive nulla.
    continue when not v_voted and v_ns = pa.shooting and v_nd = pa.dribbling and v_ndef = pa.defending;

    update public.player_attributes upd
    set shooting  = v_ns,
        passing   = greatest(1, least(99, round(upd.passing + v_tech, 1))),
        dribbling = v_nd,
        vision    = greatest(1, least(99, round(upd.vision + v_tact, 1))),
        defending = v_ndef,
        updated_at = now()
    where upd.player_id = r.player_id
    returning to_jsonb(upd.*) - 'player_id' - 'updated_at' - 'updated_by' into v_new;

    -- Il numero di voti e i delta dei voti si registrano solo con almeno 3 voti (come per le medie).
    insert into public.attribute_history (player_id, attributes, reason, changed_by, match_id, changes)
    values (r.player_id, v_new, 'match', null, p_match_id,
            jsonb_strip_nulls(jsonb_build_object(
              'technique', case when v_voted then round(v_tech, 2) end,
              'tactics', case when v_voted then round(v_tact, 2) end,
              'ratings', case when v_voted then r.n end,
              'goals', r.goals,
              'conceded', v_conceded,
              'goal_shooting', round(v_gs, 2),
              'goal_defending', round(v_gdef, 2))));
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

-- Come in 0006, con una regola in più: il risultato non si corregge più dopo la scadenza delle votazioni
-- (da lì in poi gol e marcatori incidono sulle caratteristiche, quindi non devono più cambiare).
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
