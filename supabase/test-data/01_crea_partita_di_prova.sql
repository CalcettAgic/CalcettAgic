-- AGIC FOOTBALL CLUB - Partita di prova con giocatori finti.
-- Da lanciare a mano nel Supabase SQL Editor (NON e' una migrazione). Crea 8 giocatori "[TEST] ..." + 1 admin "[TEST] Admin" (nessuno
-- puo' fare login: email .invalid), una partita 4 contro 4 gia' giocata e vota tutto come se fossero i giocatori veri, poi chiude
-- la partita come fa l'app. Alla fine mostra le caratteristiche dei giocatori di prova.
--
-- Si puo' rilanciare piu' volte: usa gli stessi giocatori e crea una nuova partita. Gli effetti si sommano come nella realta'
-- (tetti nei 30 giorni compresi). Per eliminare tutto: 02_pulisci_dati_di_prova.sql.
--
-- Cosa simula: risultato 6-2. Gol: Paolo Neri 3, Andrea Verdi 2, Luca Bianchi 1 (e un autogol), Matteo Blu 1.
-- Voti: Paolo Neri riceve 9, Luca e Matteo 7, Davide 5, gli altri 6. Quindi Paolo sale di piu' (voti + gol, fino al limite di +3 a
-- partita), Davide scende (voti bassi), i difensori della squadra A prendono il bonus difesa e la squadra B perde un po' di
-- difesa e di doti da portiere.

do $$
declare
  v_names constant text[] := array['Marco Rossi', 'Luca Bianchi', 'Andrea Verdi', 'Paolo Neri', 'Simone Gialli', 'Matteo Blu', 'Davide Viola', 'Fabio Grigi'];
  v_roles constant public.player_role[] := array['GK', 'DEF', 'DEF', 'FWD', 'MID', 'MID', 'FWD', 'DEF'];
  v_votes constant integer[] := array[6, 7, 6, 9, 6, 7, 5, 6];
  v_keys constant text[] := array['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision',
                                  'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'];
  v_ids uuid[] := '{}';
  v_admin uuid;
  v_id uuid;
  v_email text;
  v_level integer;
  v_attrs jsonb;
  v_venue uuid;
  v_match uuid;
  v_version timestamptz;
  v_assign jsonb;
  v_stats jsonb;
  v_ratings jsonb;
  p integer;
begin
  -- Utenti di prova: p = 0 e' l'admin, da 1 a 8 i giocatori.
  for p in 0..8 loop
    v_email := format('test.agic+%s@example.invalid', p);
    select id into v_id from auth.users where email = v_email;
    if v_id is null then
      v_id := gen_random_uuid();
      insert into auth.users (id, email, raw_user_meta_data)
      values (v_id, v_email, jsonb_build_object('full_name', '[TEST] ' || case when p = 0 then 'Admin' else v_names[p] end));
    end if;
    if p = 0 then
      update public.profiles set status = 'active', app_role = 'admin' where id = v_id;
      v_admin := v_id;
    else
      update public.profiles set status = 'active', app_role = 'user', preferred_role = v_roles[p] where id = v_id;
      v_ids := v_ids || v_id;
    end if;
  end loop;

  -- Valutazione base 55-65 (solo la prima volta).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  for p in 1..8 loop
    if not exists (select 1 from public.player_attributes where player_id = v_ids[p]) then
      v_level := 55 + (p * 3) % 11;
      select jsonb_object_agg(k, v_level) || jsonb_build_object('skill_moves', 3, 'weak_foot', 3) into v_attrs from unnest(v_keys) as k;
      perform public.admin_set_attributes(v_ids[p], v_attrs);
    end if;
  end loop;

  -- Partita 4 contro 4: la crea il primo giocatore, tutti si iscrivono.
  perform set_config('request.jwt.claim.sub', v_ids[1]::text, true);
  v_venue := public.create_venue('[TEST] Campo ' || to_char(clock_timestamp(), 'HH24MISSMS'), 'Via Prova 1', null);
  v_match := public.create_match(v_venue, now() + interval '48 hours', now() + interval '49 hours', now() + interval '24 hours', 4, 'Partita di prova');
  for p in 1..8 loop
    perform set_config('request.jwt.claim.sub', v_ids[p]::text, true);
    perform public.set_attendance(v_match, 'yes');
  end loop;

  -- Squadre: 1-4 contro 5-8, modulo 1-2 (porta, 1 difensore, 2 attaccanti).
  select jsonb_agg(jsonb_build_object('player_id', v_ids[g.n], 'team', case when g.n <= 4 then 'A' else 'B' end,
                                      'slot', (g.n - 1) % 4, 'gk_order', (g.n - 1) % 4 + 1) order by g.n)
  into v_assign from generate_series(1, 8) as g(n);
  perform set_config('request.jwt.claim.sub', v_ids[1]::text, true);
  perform public.save_teams(v_match, '1-2', '1-2', v_assign);

  -- La partita risulta gia' giocata e si inserisce il risultato.
  update public.matches
  set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', rsvp_deadline = now() - interval '3 hours'
  where id = v_match;
  select teams_updated_at into v_version from public.matches where id = v_match;
  v_stats := jsonb_build_array(
    jsonb_build_object('player_id', v_ids[4], 'goals', 3, 'own_goals', 0),
    jsonb_build_object('player_id', v_ids[3], 'goals', 2, 'own_goals', 0),
    jsonb_build_object('player_id', v_ids[2], 'goals', 1, 'own_goals', 1),
    jsonb_build_object('player_id', v_ids[6], 'goals', 1, 'own_goals', 0));
  perform public.set_match_result(v_match, v_version, 6, 2, v_stats);

  -- Tutti votano tutti gli altri (stesso voto per lo stesso giocatore) e indicano l'MVP.
  for p in 1..8 loop
    select jsonb_agg(jsonb_build_object('player_id', v_ids[g.n], 'overall', v_votes[g.n]) order by g.n)
    into v_ratings from generate_series(1, 8) as g(n) where g.n <> p;
    perform set_config('request.jwt.claim.sub', v_ids[p]::text, true);
    perform public.submit_ratings(v_match, v_ratings, case when p = 4 then v_ids[3] else v_ids[4] end, 4, 5);
  end loop;

  -- Chiude le votazioni e aggiorna le caratteristiche, come fa l'app dopo le 48 ore.
  update public.matches set ratings_close_at = now() - interval '1 minute' where id = v_match;
  perform set_config('request.jwt.claim.sub', v_ids[1]::text, true);
  perform public.finalize_match(v_match);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;

-- Caratteristiche attuali dei giocatori di prova (la prima volta partono da 55-65).
select p.full_name,
       a.shooting, a.passing, a.dribbling, a.vision, a.defending,
       a.gk_reflexes, a.gk_positioning, a.gk_handling, a.gk_diving
from public.profiles p
join auth.users u on u.id = p.id
join public.player_attributes a on a.player_id = p.id
where u.email like 'test.agic+%@example.invalid'
order by p.full_name;
