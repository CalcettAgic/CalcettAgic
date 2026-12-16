-- CalcettAgic - Step 5.12: le email che non possono partire restano "in attesa" e le invia a mano un admin.
-- Prima un avviso senza nessun Gmail valido veniva riprovato ogni ora in silenzio. Ora:
--   * l'avviso finisce in private.notification_pending (nessun admin con permesso valido, oppure l'invio e' fallito);
--   * gli admin lo vedono (banner + scheda in Admin), rinnovano il permesso e premono "Invia ora" (o "Non inviare");
--   * il controllo orario (pg_cron) resta solo per il promemoria delle 24 ore, e salta gli avvisi gia' in attesa.

create table private.notification_pending (
  match_id uuid not null references public.matches (id) on delete cascade,
  kind text not null check (kind in ('new_match', 'result_open', 'reminder', 'closed')),
  created_at timestamptz not null default now(),
  primary key (match_id, kind)
);

-- La funzione del server non e' riuscita a spedire: l'avviso torna da fare, ma a mano (non piu' riprovato da solo).
create or replace function public.release_notification(p_kind text, p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.notification_log where match_id = p_match_id and kind = p_kind;
  if p_kind <> 'test' and exists (select 1 from public.matches where id = p_match_id) then
    insert into private.notification_pending (match_id, kind) values (p_match_id, p_kind) on conflict do nothing;
  end if;
end;
$$;

-- Promemoria delle 24 ore (pg_cron ogni ora). Gli altri avvisi partono dai trigger; se non possono, restano in attesa.
create or replace function private.send_pending_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select m.id
    from public.matches m
    where m.status = 'scheduled' and m.result_at is not null and m.finalized_at is null
      and m.ratings_close_at > now() and m.ratings_close_at <= now() + interval '24 hours'
      and not exists (select 1 from private.notification_log l where l.match_id = m.id and l.kind = 'reminder')
      and not exists (select 1 from private.notification_pending p where p.match_id = m.id and p.kind = 'reminder')
  loop
    if private.notify_event('reminder', r.id) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Dati per la funzione: come nella 0026, con tre differenze.
--   * p_profile_id valorizzato (una richiesta manuale di un admin, vedi admin_request_notification) non dipende dagli interruttori;
--   * senza nessun admin con permesso valido l'avviso va "in attesa" invece di essere riprovato;
--   * quando l'avviso parte, o non serve piu', esce dall'attesa.
create or replace function public.notification_payload(p_kind text, p_match_id uuid default null, p_profile_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_claimed integer;
  v_match jsonb := null;
  v_recipients jsonb;
  v_preferred uuid;
  v_senders jsonb;
begin
  if p_kind not in ('new_match', 'result_open', 'reminder', 'closed', 'test') then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;

  if p_kind <> 'test' then
    select * into m from public.matches where id = p_match_id;
    if not found then
      return jsonb_build_object('skip', true, 'reason', 'partita non trovata');
    end if;
    if m.status <> 'scheduled'
       or (p_kind = 'result_open' and (m.result_at is null or m.finalized_at is not null))
       or (p_kind = 'closed' and m.finalized_at is null)
       or (p_kind = 'reminder' and (m.result_at is null or m.finalized_at is not null or m.ratings_close_at <= now())) then
      delete from private.notification_pending where match_id = m.id and kind = p_kind;
      return jsonb_build_object('skip', true, 'reason', 'avviso non più necessario');
    end if;
    if p_kind <> 'new_match' and p_profile_id is null
       and not coalesce((select enabled from public.notification_settings where kind = p_kind), false) then
      return jsonb_build_object('skip', true, 'reason', 'avviso disattivato');
    end if;
  end if;

  v_preferred := case
    when p_kind = 'test' then p_profile_id
    else coalesce((select h.profile_id from private.sender_hints h where h.match_id = m.id and h.kind = p_kind), m.created_by)
  end;
  select coalesce(jsonb_agg(g.profile_id order by (g.profile_id = v_preferred) desc, g.granted_at), '[]'::jsonb)
  into v_senders
  from private.gmail_grants g
  join public.profiles p on p.id = g.profile_id and p.status = 'active' and p.app_role = 'admin'
  where g.status = 'ok' and (p_kind <> 'test' or g.profile_id = p_profile_id);
  if jsonb_array_length(v_senders) = 0 then
    if p_kind not in ('test', 'new_match') then
      insert into private.notification_pending (match_id, kind) values (m.id, p_kind) on conflict do nothing;
    end if;
    return jsonb_build_object('skip', true, 'reason', 'nessun admin con il Gmail collegato', 'no_sender', true);
  end if;

  if p_kind <> 'test' then
    if p_kind = 'new_match' and (select count(*) from private.notification_log where kind = 'new_match' and sent_at > now() - interval '24 hours') >= 5 then
      return jsonb_build_object('skip', true, 'reason', 'troppi avvisi di nuove partite nelle ultime 24 ore');
    end if;
    insert into private.notification_log (match_id, kind) values (m.id, p_kind) on conflict do nothing;
    get diagnostics v_claimed = row_count;
    delete from private.notification_pending where match_id = m.id and kind = p_kind;
    if v_claimed = 0 then
      return jsonb_build_object('skip', true, 'reason', 'già inviato');
    end if;

    select jsonb_build_object(
      'id', m.id, 'starts_at', m.starts_at, 'rsvp_deadline', m.rsvp_deadline, 'players_per_team', m.players_per_team,
      'venue', v.name, 'address', v.address, 'score_a', m.score_a, 'score_b', m.score_b,
      'ratings_close_at', m.ratings_close_at, 'match_quality', m.match_quality,
      'mvp', (select coalesce(nullif(btrim(p.nickname), ''), split_part(p.full_name, ' ', 1)) from public.profiles p where p.id = m.mvp_id),
      'voters', (select count(distinct rater_id) from public.ratings where match_id = m.id),
      'roster', (select count(*) from public.match_teams where match_id = m.id))
    into v_match
    from public.venues v where v.id = m.venue_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'email', u.email,
           'name', coalesce(nullif(btrim(p.nickname), ''), split_part(p.full_name, ' ', 1)))), '[]'::jsonb)
  into v_recipients
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.status = 'active' and u.email is not null
    and (p_kind = 'test' or not exists (select 1 from public.email_opt_out o where o.profile_id = p.id))
    and case p_kind
      when 'test' then p.id = p_profile_id
      when 'new_match' then p.id is distinct from m.created_by
      when 'result_open' then exists (select 1 from public.match_teams t where t.match_id = m.id and t.player_id = p.id)
      when 'reminder' then exists (select 1 from public.match_teams t where t.match_id = m.id and t.player_id = p.id)
        and not exists (select 1 from public.ratings x where x.match_id = m.id and x.rater_id = p.id)
      else true
    end;

  return jsonb_build_object('skip', false, 'kind', p_kind, 'match', v_match, 'recipients', v_recipients, 'senders', v_senders);
end;
$$;

-- ---------------------------------------------------------------- per gli admin
-- Email in attesa di invio (nessun permesso valido o invio fallito).
create function public.admin_list_pending_notifications()
returns jsonb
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'match_id', n.match_id, 'kind', n.kind, 'created_at', n.created_at,
      'starts_at', m.starts_at, 'score_a', m.score_a, 'score_b', m.score_b) order by n.created_at)
    from private.notification_pending n join public.matches m on m.id = n.match_id), '[]'::jsonb);
end;
$$;

create function public.admin_dismiss_notification(p_kind text, p_match_id uuid)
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
  delete from private.notification_pending where match_id = p_match_id and kind = p_kind;
  -- Scartata: conta come gestita, cosi' ne' il controllo orario ne' un nuovo tentativo la rimettono in coda.
  if p_kind in ('result_open', 'reminder', 'closed') and exists (select 1 from public.matches where id = p_match_id) then
    insert into private.notification_log (match_id, kind) values (p_match_id, p_kind) on conflict do nothing;
  end if;
end;
$$;

-- Invio manuale dal proprio Gmail: la nuova partita (sempre manuale) e le email rimaste in attesa.
create or replace function public.admin_request_notification(p_kind text, p_match_id uuid)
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
  if p_kind not in ('new_match', 'result_open', 'reminder', 'closed') then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;
  m := private.lock_match(p_match_id);
  if p_kind = 'new_match' then
    if m.status <> 'scheduled' or m.starts_at <= now() then
      raise exception 'La partita non è più in programma' using errcode = '22023';
    end if;
  elsif not exists (select 1 from private.notification_pending where match_id = m.id and kind = p_kind) then
    raise exception 'Non c''è nessuna email in attesa per questa partita' using errcode = '22023';
  end if;
  if exists (select 1 from private.notification_log where match_id = m.id and kind = p_kind) then
    raise exception 'L''email di questa partita è già stata inviata' using errcode = '22023';
  end if;
  if not exists (select 1 from private.gmail_grants where profile_id = c.caller_id and status = 'ok') then
    raise exception 'Collega prima il tuo Gmail (pagina Admin)' using errcode = '22023';
  end if;
  insert into private.sender_hints (match_id, kind, profile_id) values (m.id, p_kind, c.caller_id)
  on conflict (match_id, kind) do update set profile_id = excluded.profile_id;
  if not private.notify_event(p_kind, m.id, c.caller_id, true) then
    raise exception 'Le email non sono ancora configurate (vedi supabase/email_setup.sql)' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------- permessi
revoke execute on function public.admin_list_pending_notifications() from public, anon;
grant execute on function public.admin_list_pending_notifications() to authenticated;
revoke execute on function public.admin_dismiss_notification(text, uuid) from public, anon;
grant execute on function public.admin_dismiss_notification(text, uuid) to authenticated;
revoke execute on function public.admin_request_notification(text, uuid) from public, anon;
grant execute on function public.admin_request_notification(text, uuid) to authenticated;
revoke execute on function public.release_notification(text, uuid) from public, anon, authenticated;
revoke execute on function public.notification_payload(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.send_pending_notifications() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.notification_payload(text, uuid, uuid) to service_role;
    grant execute on function public.release_notification(text, uuid) to service_role;
  end if;
end;
$$;
