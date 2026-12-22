-- CalcettAgic - Step 5.20: infortuni.
-- Chi inserisce il risultato puo' segnare, per ogni giocatore in squadra, che si e' fatto male in quella partita (match_player_stats.injured).
-- Un giocatore e' "infortunato" finche' l'ultima partita che ha giocato lo registra come tale: se salta delle partite resta infortunato,
-- appena torna in campo (e li' non e' segnato) risulta di nuovo a posto. Serve a mostrare la fascia sulla carta e il quadratino viola
-- nelle presenze. Non incide su caratteristiche, classifiche o voti.
-- set_match_result e' la versione della 0030, con il campo in piu'.

alter table public.match_player_stats
  add column injured boolean not null default false;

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
  insert into public.match_player_stats (match_id, player_id, goals, own_goals, assists, conceded, injured)
  select p_match_id, s.player_id, coalesce(s.goals, 0), coalesce(s.own_goals, 0), coalesce(s.assists, 0), s.conceded, coalesce(s.injured, false)
  from jsonb_to_recordset(coalesce(p_stats, '[]'))
    as s(player_id uuid, goals integer, own_goals integer, assists integer, conceded integer, injured boolean)
  where coalesce(s.goals, 0) > 0 or coalesce(s.own_goals, 0) > 0 or coalesce(s.assists, 0) > 0 or s.conceded is not null
     or coalesce(s.injured, false);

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

-- Chi e' infortunato adesso: l'ultima partita giocata (con risultato) dice che si e' fatto male. Restituisce l'elenco degli id.
create function public.get_injured_players()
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
    select jsonb_agg(x.player_id)
    from (
      select distinct on (t.player_id) t.player_id, coalesce(s.injured, false) as injured
      from public.match_teams t
      join public.matches m on m.id = t.match_id and m.status = 'scheduled' and m.result_at is not null
      left join public.match_player_stats s on s.match_id = t.match_id and s.player_id = t.player_id
      order by t.player_id, m.starts_at desc
    ) x
    where x.injured
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.get_injured_players() from public, anon;
grant execute on function public.get_injured_players() to authenticated;
