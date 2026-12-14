-- AGIC FOOTBALL CLUB - Step 5.2: altri poteri degli admin.
--   1. Iscrivere un giocatore a una partita al posto suo (azione 'add' dell'organizzatore/admin).
--   2. Riaprire una partita chiusa per correggere il risultato (admin): le caratteristiche tornano com'erano prima della partita.
--   3. Eliminare una partita (admin). Una partita chiusa va prima riaperta.
--   4. Nominare un altro admin (admin). Togliere i permessi resta una cosa da fare sul database.

-- ---------------------------------------------------------------- 1. iscrivere un giocatore
-- Come la versione precedente (promote / demote / remove) piu' 'add': solo un admin conferma subito un membro attivo se c'e' posto,
-- anche se aveva risposto "Non partecipo" o dopo la scadenza (es. chi arriva all'ultimo). Il profilo si blocca prima della partita
-- (stesso ordine della disattivazione di un membro), cosi' non si puo' iscrivere chi viene disattivato nello stesso momento.
create or replace function public.organizer_set_attendance(p_match_id uuid, p_player_id uuid, p_action text)
returns public.attendance_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_current public.attendance_status;
  v_new public.attendance_status;
  v_pos bigint;
begin
  if p_action is null or p_action not in ('promote', 'demote', 'remove', 'add') then
    raise exception 'Azione non valida' using errcode = '22023';
  end if;

  if p_action = 'add' then
    if not public.is_admin() then
      raise exception 'Solo un admin può iscrivere un giocatore al posto suo' using errcode = '42501';
    end if;
    perform 1 from public.profiles where id = p_player_id and status = 'active' for share;
    if not found then
      raise exception 'Il giocatore non è un membro attivo' using errcode = '22023';
    end if;
  end if;

  m := private.lock_managed_match(p_match_id);

  if p_action = 'add' then
    select status into v_current from public.attendances
    where match_id = p_match_id and player_id = p_player_id
    for update;
    if v_current = 'confirmed' then
      raise exception 'Il giocatore è già confermato' using errcode = '22023';
    end if;
    if private.confirmed_count(p_match_id) >= 2 * m.players_per_team then
      raise exception 'Partita piena: libera un posto o passa a una modalità più grande' using errcode = '22023';
    end if;
    insert into public.attendances (match_id, player_id, status, waitlist_pos, updated_at)
    values (p_match_id, p_player_id, 'confirmed', null, now())
    on conflict (match_id, player_id)
    do update set status = 'confirmed', waitlist_pos = null, updated_at = now();
    return 'confirmed';
  end if;

  select status into v_current from public.attendances
  where match_id = p_match_id and player_id = p_player_id
  for update;
  if not found then
    raise exception 'Il giocatore non ha risposto a questa partita' using errcode = 'P0002';
  end if;

  if p_action = 'promote' then
    if v_current <> 'waitlist' then
      raise exception 'Il giocatore non è in lista d''attesa' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles where id = p_player_id and status = 'active') then
      raise exception 'Il giocatore non è un membro attivo' using errcode = '22023';
    end if;
    if private.confirmed_count(p_match_id) >= 2 * m.players_per_team then
      raise exception 'Partita piena: libera un posto o passa a una modalità più grande' using errcode = '22023';
    end if;
    v_new := 'confirmed';
  elsif p_action = 'demote' then
    if v_current <> 'confirmed' then
      raise exception 'Il giocatore non è tra i confermati' using errcode = '22023';
    end if;
    v_new := 'waitlist';
    select coalesce(min(waitlist_pos) - 1, nextval('public.waitlist_seq')) into v_pos
    from public.attendances where match_id = p_match_id and status = 'waitlist';
  else
    if v_current = 'declined' then
      raise exception 'Il giocatore non partecipa già' using errcode = '22023';
    end if;
    v_new := 'declined';
  end if;

  update public.attendances
  set status = v_new, waitlist_pos = v_pos, updated_at = now()
  where match_id = p_match_id and player_id = p_player_id;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------- 2. riaprire una partita chiusa
-- Riporta le caratteristiche dei giocatori a com'erano subito prima della partita (l'ultima fotografia in attribute_history
-- precedente a quella della partita), cancella le righe di storia della partita, toglie MVP e Match Quality e riapre le votazioni
-- per 48 ore. Il risultato torna correggibile; i voti gia' dati restano e si possono modificare.
-- Si puo' fare solo se, per ogni giocatore, quella partita e' ancora la sua ultima modifica: se dopo ci sono altre partite chiuse o
-- modifiche di un admin, tornare indietro cancellerebbe anche quelle.
create function public.admin_reopen_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
  r record;
  v_prev jsonb;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  m := private.lock_match(p_match_id);
  if m.finalized_at is null then
    raise exception 'La partita non è chiusa' using errcode = '22023';
  end if;

  -- Blocca prima le caratteristiche (in ordine fisso), poi controlla: nessuna chiusura concorrente puo' inserirsi in mezzo.
  perform 1 from public.player_attributes
  where player_id in (select h.player_id from public.attribute_history h where h.match_id = p_match_id and h.reason = 'match')
  order by player_id
  for update;

  if exists (
    select 1 from public.attribute_history h
    where h.match_id = p_match_id and h.reason = 'match'
      and exists (select 1 from public.attribute_history h2 where h2.player_id = h.player_id and h2.id > h.id)
  ) then
    raise exception 'Dopo questa partita le caratteristiche di alcuni giocatori sono cambiate di nuovo (altra partita o modifica di un admin): riaprirla cancellerebbe anche quelle modifiche' using errcode = '22023';
  end if;

  -- Anche i giocatori senza riga di storia per questa partita contano: ogni partita chiusa abbassa il peso delle successive
  -- (K dipende dalle partite giocate), quindi se dopo ce ne sono altre con gli stessi giocatori non si puo' tornare indietro.
  if exists (
    select 1 from public.match_teams t
    where t.match_id = p_match_id
      and (
        exists (select 1 from public.attribute_history h
                where h.player_id = t.player_id and h.match_id is distinct from p_match_id and h.changed_at >= m.finalized_at)
        or exists (select 1 from public.match_teams t2 join public.matches m2 on m2.id = t2.match_id
                   where t2.player_id = t.player_id and m2.id <> p_match_id and m2.finalized_at > m.finalized_at)
      )
  ) then
    raise exception 'Dopo questa partita ci sono altre partite chiuse o modifiche degli stessi giocatori: riaprirla non è più possibile' using errcode = '22023';
  end if;

  for r in
    select h.id, h.player_id from public.attribute_history h
    where h.match_id = p_match_id and h.reason = 'match'
    order by h.player_id
  loop
    select h.attributes into v_prev from public.attribute_history h
    where h.player_id = r.player_id and h.id < r.id
    order by h.id desc limit 1;
    if v_prev is null then
      raise exception 'Manca la valutazione precedente di un giocatore: impossibile tornare indietro' using errcode = '22023';
    end if;

    update public.player_attributes pa
    set pace = coalesce((v_prev ->> 'pace')::numeric, pa.pace),
        shooting = coalesce((v_prev ->> 'shooting')::numeric, pa.shooting),
        passing = coalesce((v_prev ->> 'passing')::numeric, pa.passing),
        dribbling = coalesce((v_prev ->> 'dribbling')::numeric, pa.dribbling),
        defending = coalesce((v_prev ->> 'defending')::numeric, pa.defending),
        physical = coalesce((v_prev ->> 'physical')::numeric, pa.physical),
        stamina = coalesce((v_prev ->> 'stamina')::numeric, pa.stamina),
        vision = coalesce((v_prev ->> 'vision')::numeric, pa.vision),
        gk_reflexes = coalesce((v_prev ->> 'gk_reflexes')::numeric, pa.gk_reflexes),
        gk_positioning = coalesce((v_prev ->> 'gk_positioning')::numeric, pa.gk_positioning),
        gk_handling = coalesce((v_prev ->> 'gk_handling')::numeric, pa.gk_handling),
        gk_diving = coalesce((v_prev ->> 'gk_diving')::numeric, pa.gk_diving),
        gk_kicking = coalesce((v_prev ->> 'gk_kicking')::numeric, pa.gk_kicking),
        updated_at = now()
    where pa.player_id = r.player_id;
  end loop;

  delete from public.attribute_history where match_id = p_match_id and reason = 'match';

  update public.matches
  set finalized_at = null, mvp_id = null, match_quality = null,
      ratings_close_at = now() + interval '48 hours', updated_at = now()
  where id = p_match_id;
end;
$$;

-- ---------------------------------------------------------------- 3. eliminare una partita
-- Presenze, squadre, risultato, voti e feedback vanno via a cascata; gli highlights restano senza partita.
-- Una partita chiusa ha gia' cambiato le caratteristiche: va prima riaperta, cosi' i giocatori tornano com'erano.
create function public.admin_delete_match(p_match_id uuid)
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
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  m := private.lock_match(p_match_id);
  if m.finalized_at is not null then
    raise exception 'La partita è chiusa e ha già cambiato le caratteristiche: riaprila prima di eliminarla' using errcode = '22023';
  end if;
  delete from public.matches where id = p_match_id;
end;
$$;

-- ---------------------------------------------------------------- 4. nominare un admin
-- Solo la nomina: togliere i permessi a un admin resta un'operazione da fare sul database. Cosi' un account compromesso non puo'
-- declassare l'altro admin (e poi disattivarlo, visto che admin_set_member_status rifiuta solo i bersagli che sono admin).
create function public.admin_make_admin(p_target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = p_target and status = 'active' for update;
  if not found then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;
  update public.profiles set app_role = 'admin' where id = p_target;
end;
$$;

revoke execute on function public.organizer_set_attendance(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_reopen_match(uuid) from public, anon;
revoke execute on function public.admin_delete_match(uuid) from public, anon;
revoke execute on function public.admin_make_admin(uuid) from public, anon;

grant execute on function public.organizer_set_attendance(uuid, uuid, text) to authenticated;
grant execute on function public.admin_reopen_match(uuid) to authenticated;
grant execute on function public.admin_delete_match(uuid) to authenticated;
grant execute on function public.admin_make_admin(uuid) to authenticated;
