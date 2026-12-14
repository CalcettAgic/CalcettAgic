-- AGIC FOOTBALL CLUB - Step 4.8: crescita piu' rapida e bonus per chi gioca.
-- Sostituisce finalize_match della 0011. Si parte da valutazioni 50-60 e si gioca circa ogni due settimane: serve una crescita
-- piu' decisa, senza perdere il bilanciamento (alzano di piu' solo quelli che i colleghi votano meglio).
--   * Voti: spinta x1.5; K = 30 / (30 + partite già chiuse) invece di 10 / (10 + partite) (calo molto piu' lento);
--     tetto per partita +/-3 invece di +/-2. Un voto medio di 7 vale circa +0.75 alla prima partita e circa +14 in un anno.
--   * Bonus per chi gioca: +0.1 * K a ogni partita su tiro, passaggio, dribbling, visione e difesa (le doti che muovono i voti).
--     Velocita', fisico e resistenza restano agli admin. Conta solo nelle partite con almeno 6 giocatori e ha un tetto di
--   * Tetti nel tempo, per giocatore e su 30 giorni: +/-4 sui voti (chi inserisce partite finte con complici non puo' spingere
--     all'infinito), +/-1.5 sui soli effetti dei gol, +0.4 sul bonus di presenza.
--   * Gol, gol subiti e portiere a turno: come nella 0011 (stessi pesi, stesso tetto di +/-1.5 ogni 30 giorni sui soli gol,
--     stesso calo con le partite).
--   * Saturazione: ogni aumento si riduce man mano che la caratteristica sale sopra 60 (a 80 vale circa la meta', a 90 circa un quarto,
--     mai meno del 5%), cosi' voti buoni e costanti non portano tutti a 99. Le diminuzioni non sono ridotte.

-- Riduce un aumento in base al livello attuale della caratteristica (fino a 60 nessuna riduzione).
create function private.damp(p_delta numeric, p_current numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_delta > 0 then p_delta * greatest(0.05, least(1, (99 - p_current) / 39.0)) else p_delta end;
$$;

revoke all on function private.damp(numeric, numeric) from public, anon, authenticated;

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
  v_ks numeric;
  v_voted boolean;
  v_tech numeric;
  v_tact numeric;
  v_sector text;
  v_conceded integer;
  v_total integer;
  v_stats_ok boolean;
  v_diff numeric;
  v_exp numeric;
  v_w numeric;
  v_gs numeric;
  v_gd numeric;
  v_gdef numeric;
  v_ggk numeric;
  v_bonus numeric;
  v_rs numeric;
  v_rt numeric;
  v_rtc numeric;
  v_rd numeric;
  v_rk numeric;
  v_rp numeric;
  v_d_shoot numeric;
  v_d_pass numeric;
  v_d_drib numeric;
  v_d_vis numeric;
  v_d_def numeric;
  v_ns numeric;
  v_np numeric;
  v_nd numeric;
  v_nv numeric;
  v_ndef numeric;
  v_nrefl numeric;
  v_npos numeric;
  v_nhand numeric;
  v_ndive numeric;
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
  v_stats_ok := (select count(*) from public.match_teams where match_id = p_match_id) >= 6;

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

    v_k := 30.0 / (30 + v_games);
    -- Gol, gol subiti e portiere restano con il calo di prima: la nuova scala vale solo per voti e bonus di presenza.
    v_ks := 10.0 / (10 + v_games);

    -- Tetti nel tempo (ultimi 30 giorni): +/-4 sui voti, +/-1.5 sui soli effetti dei gol, +0.4 sul bonus di presenza.
    select coalesce(sum((h.changes ->> 'technique')::numeric), 0),
           coalesce(sum((h.changes ->> 'tactics')::numeric), 0),
           coalesce(sum((h.changes ->> 'goal_shooting')::numeric), 0),
           coalesce(sum((h.changes ->> 'goal_defending')::numeric), 0),
           coalesce(sum((h.changes ->> 'goal_keeping')::numeric), 0),
           coalesce(sum((h.changes ->> 'participation')::numeric), 0)
    into v_rt, v_rtc, v_rs, v_rd, v_rk, v_rp
    from public.attribute_history h
    where h.player_id = r.player_id and h.reason = 'match' and h.changed_at > now() - interval '30 days';

    -- Voti: media prudente (pochi voti restano vicini a 6); servono almeno 3 voti.
    v_voted := r.n >= 3;
    v_tech := 0;
    v_tact := 0;
    if v_voted then
      v_tech := ((r.sum_tech + 30.0) / (r.n + 5) - 6) * 1.5 * v_k;
      v_tact := ((r.sum_tact + 30.0) / (r.n + 5) - 6) * 1.5 * v_k;
      v_tech := greatest(least(0, -4 - v_rt), least(greatest(0, 4 - v_rt), v_tech));
      v_tact := greatest(least(0, -4 - v_rtc), least(greatest(0, 4 - v_rtc), v_tact));
    end if;

    -- Gol fatti e subiti, portiere a turno e bonus per chi gioca.
    v_sector := private.slot_sector(case r.team when 'A' then m.formation_a else m.formation_b end, r.slot);
    v_conceded := case r.team when 'A' then m.score_b else m.score_a end;
    v_gs := 0;
    v_gd := 0;
    v_gdef := 0;
    v_ggk := 0;
    v_bonus := 0;
    if v_stats_ok then
      v_diff := greatest(-0.5, least(0.8,
                  (v_total / 2.0 - v_conceded) * 0.2 + case when v_conceded = 0 then 0.3 else 0 end));
      v_ggk := greatest(-0.5, least(0.5, (v_total / 2.0 - v_conceded) * 0.2)) * 0.3 * v_ks;
      if v_sector in ('DEF', 'MID', 'FWD') then
        v_exp := case v_sector when 'FWD' then 0.8 when 'MID' then 0.4 else 0.15 end;
        v_w := case v_sector when 'DEF' then 1.0 when 'MID' then 0.4 else 0.1 end;
        v_gs := greatest(0, least(1, (r.goals - v_exp) * 0.5)) * 0.5 * v_ks;
        v_gdef := v_diff * v_w * 0.5 * v_ks;
      end if;
      v_gdef := v_gdef - least(0.6, r.own_goals * 0.3) * 0.5 * v_ks;

      v_gs := least(v_gs, greatest(0, 1.5 - v_rs));
      v_gdef := greatest(least(0, -1.5 - v_rd), least(greatest(0, 1.5 - v_rd), v_gdef));
      v_ggk := greatest(least(0, -1.5 - v_rk), least(greatest(0, 1.5 - v_rk), v_ggk));
      v_gd := v_gs * 0.3;
      -- In centesimi interi, cosi' il tetto si somma esattamente con quanto salvato in storia.
      v_bonus := floor(least(0.1 * v_k, greatest(0, 0.4 - v_rp)) * 100) / 100;
    end if;

    v_d_shoot := private.damp(greatest(-3, least(3, v_tech + v_gs + v_bonus)), pa.shooting);
    v_d_pass := private.damp(greatest(-3, least(3, v_tech + v_bonus)), pa.passing);
    v_d_drib := private.damp(greatest(-3, least(3, v_tech + v_gd + v_bonus)), pa.dribbling);
    v_d_vis := private.damp(greatest(-3, least(3, v_tact + v_bonus)), pa.vision);
    v_d_def := private.damp(greatest(-3, least(3, v_tact + v_gdef + v_bonus)), pa.defending);
    v_tech := greatest(-3, least(3, v_tech));
    v_tact := greatest(-3, least(3, v_tact));

    v_ns := greatest(1, least(99, round(pa.shooting + v_d_shoot, 2)));
    v_np := greatest(1, least(99, round(pa.passing + v_d_pass, 2)));
    v_nd := greatest(1, least(99, round(pa.dribbling + v_d_drib, 2)));
    v_nv := greatest(1, least(99, round(pa.vision + v_d_vis, 2)));
    v_ndef := greatest(1, least(99, round(pa.defending + v_d_def, 2)));
    v_nrefl := greatest(1, least(99, round(pa.gk_reflexes + private.damp(v_ggk, pa.gk_reflexes), 2)));
    v_npos := greatest(1, least(99, round(pa.gk_positioning + private.damp(v_ggk, pa.gk_positioning), 2)));
    v_nhand := greatest(1, least(99, round(pa.gk_handling + private.damp(v_ggk, pa.gk_handling), 2)));
    v_ndive := greatest(1, least(99, round(pa.gk_diving + private.damp(v_ggk, pa.gk_diving), 2)));
    -- Senza voti, se dopo l'arrotondamento non cambia nessun valore non si scrive nulla.
    continue when not v_voted
      and v_ns = pa.shooting and v_np = pa.passing and v_nd = pa.dribbling and v_nv = pa.vision and v_ndef = pa.defending
      and v_nrefl = pa.gk_reflexes and v_npos = pa.gk_positioning and v_nhand = pa.gk_handling and v_ndive = pa.gk_diving;

    update public.player_attributes upd
    set shooting       = v_ns,
        passing        = v_np,
        dribbling      = v_nd,
        vision         = v_nv,
        defending      = v_ndef,
        gk_reflexes    = v_nrefl,
        gk_positioning = v_npos,
        gk_handling    = v_nhand,
        gk_diving      = v_ndive,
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
              'goal_defending', round(v_gdef, 2),
              'goal_keeping', round(v_ggk, 2),
              'participation', round(v_bonus, 3))));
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
